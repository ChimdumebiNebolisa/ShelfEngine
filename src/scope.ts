import { createContext, useContext } from 'react';
import { db, inExtension } from './db';

export const Scope = createContext({ db, go: (path: string) => location.assign(path) });

export function useScope() {
  const { db, go } = useContext(Scope);
  const label = inExtension ? 'Extension library' : db.sample ? 'Sample library' : 'My library';
  return { db, go, label, isSample: db.sample };
}
