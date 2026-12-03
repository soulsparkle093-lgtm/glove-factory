import React from 'react';

export const SplashScreen: React.FC = () => {
  return (
    <div className="min-h-screen w-full bg-gradient-to-br from-slate-950 via-slate-900 to-blue-950 text-white flex flex-col items-center justify-center p-6 select-none">
      <div className="flex flex-col items-center text-center">
        <div className="w-28 h-28 rounded-3xl bg-gradient-to-br from-blue-500 via-blue-600 to-indigo-700 border border-white/20 shadow-2xl flex items-center justify-center">
          <span className="text-4xl font-black tracking-wider text-white">ERP</span>
        </div>
        <h1 className="mt-6 text-2xl sm:text-3xl font-bold tracking-tight text-white">
          Gloves Factory ERP
        </h1>
      </div>
    </div>
  );
};
