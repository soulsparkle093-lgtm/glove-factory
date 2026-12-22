/**
 * Firebase Firestore Configuration for Gloves Factory ERP - Auto System
 * Connected permanently to Firebase Firestore with real-time onSnapshot listeners
 */
import { initializeApp, getApps, getApp, FirebaseApp } from 'firebase/app';
import {
  getAuth,
  Auth,
  setPersistence,
  browserLocalPersistence,
  signOut as firebaseSignOut,
  sendPasswordResetEmail,
  createUserWithEmailAndPassword
} from 'firebase/auth';
import { 
  getFirestore,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  Firestore,
  collection, 
  collectionGroup,
  doc, 
  getDoc,
  getDocFromServer,
  getDocs, 
  getDocsFromServer,
  setDoc, 
  addDoc, 
  updateDoc, 
  deleteDoc, 
  query, 
  where, 
  orderBy, 
  onSnapshot,
  writeBatch,
  runTransaction,
  increment,
  arrayUnion,
  serverTimestamp,
  deleteField
} from 'firebase/firestore';
import appletConfig from '../firebase-applet-config.json';

// Active Firebase Configuration from Cloud Provisioning
export const firebaseConfig = {
  apiKey: appletConfig.apiKey,
  authDomain: appletConfig.authDomain,
  projectId: appletConfig.projectId,
  storageBucket: appletConfig.storageBucket,
  messagingSenderId: appletConfig.messagingSenderId,
  appId: appletConfig.appId,
  firestoreDatabaseId: appletConfig.firestoreDatabaseId
};

let app: FirebaseApp;
let db: Firestore;
let auth: Auth | null = null;
let isFirebaseOnline: boolean = true;

try {
  if (!getApps().length) {
    app = initializeApp(firebaseConfig);
  } else {
    app = getApp();
  }

  // Use the dedicated databaseId provisioned for this ERP with auto long-polling fallback
  // so WebChannel stalls inside iframe/proxied networks do not drop the client offline.
  const dbId = firebaseConfig.firestoreDatabaseId || undefined;
  try {
    db = initializeFirestore(
      app,
      {
        experimentalAutoDetectLongPolling: true,
        ignoreUndefinedProperties: true,
        localCache: persistentLocalCache({
          tabManager: persistentMultipleTabManager()
        })
      },
      dbId
    );
  } catch {
    try {
      db = initializeFirestore(
        app,
        {
          experimentalAutoDetectLongPolling: true,
          ignoreUndefinedProperties: true
        },
        dbId
      );
    } catch {
      db = dbId ? getFirestore(app, dbId) : getFirestore(app);
    }
  }

  if (typeof window !== 'undefined') {
    try {
      auth = getAuth(app);
      void setPersistence(auth, browserLocalPersistence).catch(() => {
        // Ignore if browser environment restricts IndexedDB persistence
      });
    } catch {
      auth = null;
    }
  }

  isFirebaseOnline = true;
  if (typeof window !== 'undefined') {
    const testConnection = async (attempt = 0): Promise<void> => {
      try {
        await getDocFromServer(doc(db, 'test', 'connection'));
        isFirebaseOnline = true;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (msg.includes('the client is offline') || msg.includes('unavailable')) {
          if (attempt < 1) {
            await new Promise(resolve => setTimeout(resolve, 2500));
            return testConnection(attempt + 1);
          }
          console.warn('Firestore connection check deferred (operating with local cache until network responds).');
        }
      }
    };
    void testConnection();
  }
} catch (error: any) {
  console.error("Firebase initialization failed:", error?.message);
  isFirebaseOnline = false;
  // Fallback to default
  app = getApps()[0] || initializeApp(firebaseConfig);
  db = getFirestore(app);
}

export { 
  app, 
  db, 
  auth,
  setPersistence,
  browserLocalPersistence,
  firebaseSignOut,
  sendPasswordResetEmail,
  createUserWithEmailAndPassword,
  isFirebaseOnline,
  collection, 
  collectionGroup,
  doc, 
  getDoc,
  getDocFromServer,
  getDocs, 
  getDocsFromServer,
  setDoc, 
  addDoc, 
  updateDoc, 
  deleteDoc, 
  query, 
  where, 
  orderBy, 
  onSnapshot,
  writeBatch,
  runTransaction,
  increment,
  arrayUnion,
  serverTimestamp,
  deleteField
};
export default app;
