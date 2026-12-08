import { CustomerOrder, OrderCompany, Party } from '../types/factory';

export function normalizePartyName(name: string): string {
  return (name || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function levenshteinDistance(a: string, b: string): number {
  const s = a || '';
  const t = b || '';
  if (s === t) return 0;
  if (!s.length) return t.length;
  if (!t.length) return s.length;

  const prev = Array.from({ length: t.length + 1 }, (_, i) => i);
  const curr = new Array<number>(t.length + 1);

  for (let i = 1; i <= s.length; i++) {
    curr[0] = i;
    for (let j = 1; j <= t.length; j++) {
      const cost = s[i - 1] === t[j - 1] ? 0 : 1;
      curr[j] = Math.min(curr[j - 1] + 1, prev[j] + 1, prev[j - 1] + cost);
    }
    for (let j = 0; j <= t.length; j++) prev[j] = curr[j];
  }
  return prev[t.length];
}

export function partySimilarityScore(nameA: string, nameB: string): number {
  const a = normalizePartyName(nameA);
  const b = normalizePartyName(nameB);
  if (!a || !b) return 0;
  if (a === b) return 1;

  // Strip trailing plural 's' for comparisons like "OSHAWA TRADER" vs "OSHAWA TRADERS"
  const singularA = a.replace(/\bs\b/g, '').replace(/s\b/g, '');
  const singularB = b.replace(/\bs\b/g, '').replace(/s\b/g, '');
  if (singularA && singularA === singularB) return 0.96;

  const maxLen = Math.max(a.length, b.length);
  const dist = levenshteinDistance(a, b);
  const charScore = maxLen > 0 ? 1 - dist / maxLen : 0;

  const tokensA = a.split(' ').filter(Boolean);
  const tokensB = b.split(' ').filter(Boolean);
  const setB = new Set(tokensB);
  let overlap = 0;
  tokensA.forEach(tok => {
    if (setB.has(tok) || tokensB.some(bt => bt.startsWith(tok) || tok.startsWith(bt))) {
      overlap += 1;
    }
  });
  const tokenScore = overlap / Math.max(tokensA.length, tokensB.length, 1);

  return Math.max(charScore, tokenScore * 0.95);
}

export interface PartyLikeOption {
  id: string;
  name: string;
  phone?: string;
  address?: string;
  ledgerScope?: 'local' | 'export';
  type?: string;
  exportCategory?: string;
  customCategory?: string;
  source: 'party' | 'order' | 'company';
  rawParty?: Party;
}

export function findSimilarParties<T extends { name: string }>(
  candidateName: string,
  list: T[],
  excludeName?: string,
  threshold = 0.78
): Array<{ item: T; score: number }> {
  const candNorm = normalizePartyName(candidateName);
  const exclNorm = excludeName ? normalizePartyName(excludeName) : '';
  if (!candNorm || candNorm.length < 3) return [];

  return list
    .filter(item => {
      const n = normalizePartyName(item.name);
      return Boolean(n) && (!exclNorm || n !== exclNorm);
    })
    .map(item => ({ item, score: partySimilarityScore(candidateName, item.name) }))
    .filter(x => x.score >= threshold)
    .sort((a, b) => b.score - a.score);
}

export interface DuplicatePartyCluster {
  key: string;
  parties: Party[];
  score: number;
}

export function findDuplicatePartyClusters(parties: Party[], threshold = 0.84): DuplicatePartyCluster[] {
  const visited = new Set<string>();
  const clusters: DuplicatePartyCluster[] = [];

  for (let i = 0; i < parties.length; i++) {
    const p1 = parties[i];
    if (visited.has(p1.id)) continue;
    const matches: Party[] = [p1];
    let bestScore = 0;

    for (let j = i + 1; j < parties.length; j++) {
      const p2 = parties[j];
      if (visited.has(p2.id)) continue;
      const score = partySimilarityScore(p1.name, p2.name);
      if (score >= threshold) {
        matches.push(p2);
        if (score > bestScore) bestScore = score;
      }
    }

    if (matches.length > 1) {
      matches.forEach(m => visited.add(m.id));
      clusters.push({
        key: matches.map(m => m.id).join('-'),
        parties: matches,
        score: bestScore
      });
    }
  }

  return clusters;
}

export function buildMasterPartyOptions(
  parties: Party[],
  orderCompanies?: OrderCompany[],
  orders?: CustomerOrder[],
  ledgerFilter: 'all' | 'export' | 'local' = 'all'
): PartyLikeOption[] {
  const map = new Map<string, PartyLikeOption>();
  const localPartyIds = new Set<string>();
  const localPartyNames = new Set<string>();
  const exportPartyNames = new Set<string>();

  (parties || []).forEach(p => {
    const scope: 'local' | 'export' = p.ledgerScope === 'local' ? 'local' : 'export';
    const norm = normalizePartyName(p.name);
    if (scope === 'local') {
      if (p.id) localPartyIds.add(p.id);
      if (norm) localPartyNames.add(norm);
    } else if (norm) {
      exportPartyNames.add(norm);
    }
    if (ledgerFilter !== 'all' && scope !== ledgerFilter) return;
    if (!norm) return;
    map.set(norm, {
      id: p.id,
      name: p.name.trim(),
      phone: p.phone,
      address: p.address,
      ledgerScope: scope,
      type: p.type,
      exportCategory: p.exportCategory,
      customCategory: p.customCategory,
      source: 'party',
      rawParty: p
    });
  });

  (orderCompanies || []).forEach(c => {
    const norm = normalizePartyName(c.name);
    if (!norm) return;
    const compScope: 'local' | 'export' =
      c.ledgerScope === 'local'
        ? 'local'
        : c.ledgerScope === 'export'
          ? 'export'
          : localPartyNames.has(norm) && !exportPartyNames.has(norm)
            ? 'local'
            : 'export';
    if (ledgerFilter !== 'all' && compScope !== ledgerFilter) return;

    const existing = map.get(norm);
    if (existing) {
      if (!existing.phone && c.phone) existing.phone = c.phone;
      if (!existing.address && c.address) existing.address = c.address;
      return;
    }
    map.set(norm, {
      id: `comp-${c.id}`,
      name: c.name.trim(),
      phone: c.phone,
      address: c.address,
      ledgerScope: compScope,
      type: compScope === 'local' ? 'customer' : 'buyer',
      source: 'company'
    });
  });

  (orders || []).forEach(o => {
    const nm = (o.customerName || '').trim();
    if (!nm || nm.toLowerCase() === 'unassigned') return;
    const norm = normalizePartyName(nm);
    if (!norm) return;
    const isKnownLocalOrder =
      o.ledgerScope === 'local' ||
      (o.customerId && localPartyIds.has(o.customerId)) ||
      (localPartyNames.has(norm) && !exportPartyNames.has(norm));
    const orderScope: 'local' | 'export' =
      o.ledgerScope === 'export' ? 'export' : isKnownLocalOrder ? 'local' : 'export';

    if (ledgerFilter !== 'all' && orderScope !== ledgerFilter) return;

    const existing = map.get(norm);
    if (existing) {
      if (!existing.phone && o.customerPhone) existing.phone = o.customerPhone;
      return;
    }
    map.set(norm, {
      id: `ordcust-${norm}`,
      name: nm,
      phone: o.customerPhone,
      ledgerScope: orderScope,
      type: orderScope === 'local' ? 'customer' : 'buyer',
      source: 'order'
    });
  });

  return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name));
}
