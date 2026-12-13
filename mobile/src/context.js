import { createContext, useContext } from 'react';

export const AppContext = createContext({
  user: null, token: null, online: true, isOffline: false,
  login: async () => {}, logout: async () => {}, refreshUser: async () => null,
  setUser: () => {},
});
export const useApp = () => useContext(AppContext);
