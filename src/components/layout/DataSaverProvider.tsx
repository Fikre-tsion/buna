'use client';

import { createContext, useCallback, useContext, useEffect, useState } from 'react';

interface NetworkInformationLike {
  saveData?: boolean;
  effectiveType?: string;
}

interface DataSaverContextValue {
  dataSaver: boolean;
  autoDetected: boolean;
  toggleDataSaver: () => void;
  setDataSaver: (next: boolean) => void;
}

const STORAGE_KEY = 'kaffaflow.dataSaver';

const DataSaverContext = createContext<DataSaverContextValue>({
  dataSaver: false,
  autoDetected: false,
  toggleDataSaver: () => {},
  setDataSaver: () => {},
});

export function DataSaverProvider({ children }: { children: React.ReactNode }) {
  const [dataSaver, setDataSaverState] = useState(false);
  const [autoDetected, setAutoDetected] = useState(false);

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(STORAGE_KEY);
      if (saved === 'on' || saved === 'off') {
        const enabled = saved === 'on';
        setDataSaverState(enabled);
        document.documentElement.dataset.saver = enabled ? 'on' : 'off';
        return;
      }

      const nav = navigator as Navigator & { connection?: NetworkInformationLike };
      const conn = nav.connection;
      const slow =
        conn?.saveData === true ||
        conn?.effectiveType === '2g' ||
        conn?.effectiveType === 'slow-2g';

      if (slow) {
        setAutoDetected(true);
        setDataSaverState(true);
        document.documentElement.dataset.saver = 'on';
      } else {
        document.documentElement.dataset.saver = 'off';
      }
    } catch {
      // Storage or navigator.connection unavailable; stay in default mode.
    }
  }, []);

  const setDataSaver = useCallback((next: boolean) => {
    setDataSaverState(next);
    setAutoDetected(false);
    document.documentElement.dataset.saver = next ? 'on' : 'off';
    try {
      window.localStorage.setItem(STORAGE_KEY, next ? 'on' : 'off');
    } catch {
      // Ignore storage quota errors in private browsing.
    }
  }, []);

  const toggleDataSaver = useCallback(() => {
    setDataSaver(!dataSaver);
  }, [dataSaver, setDataSaver]);

  return (
    <DataSaverContext.Provider
      value={{ dataSaver, autoDetected, toggleDataSaver, setDataSaver }}
    >
      {children}
    </DataSaverContext.Provider>
  );
}

export function useDataSaver() {
  return useContext(DataSaverContext);
}
