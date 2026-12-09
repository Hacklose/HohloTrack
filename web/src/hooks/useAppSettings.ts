import { useEffect, useState, type Dispatch, type SetStateAction } from 'react';
import { parseRoute } from '../router';

export interface AppSettings {
  hash: string;
  route: ReturnType<typeof parseRoute>;
  collapsed: boolean;
  setCollapsed: Dispatch<SetStateAction<boolean>>;
  menu: boolean;
  setMenu: Dispatch<SetStateAction<boolean>>;
  theme: 'dark' | 'light';
  setTheme: Dispatch<SetStateAction<'dark' | 'light'>>;
  changeTheme: (value: string) => void;
  density: 'comfortable' | 'compact';
  setDensity: Dispatch<SetStateAction<'comfortable' | 'compact'>>;
  changeDensity: (value: string) => void;
  modal: 'command' | 'help' | null;
  setModal: Dispatch<SetStateAction<'command' | 'help' | null>>;
  commandQuery: string;
  setCommandQuery: Dispatch<SetStateAction<string>>;
  confirmReconnect: boolean;
  setConfirmReconnect: Dispatch<SetStateAction<boolean>>;
}

export function useAppSettings(): AppSettings {
  const [hash, setHash] = useState(() => location.hash);
  const [collapsed, setCollapsed] = useState(false);
  const [menu, setMenu] = useState(false);
  const [theme, setTheme] = useState<'dark' | 'light'>(
    () => (localStorage.getItem('companion.theme') as 'dark' | 'light') || 'dark',
  );
  const [density, setDensity] = useState<'comfortable' | 'compact'>(
    () => (localStorage.getItem('companion.density') as 'comfortable' | 'compact') || 'comfortable',
  );
  const [modal, setModal] = useState<'command' | 'help' | null>(null);
  const [commandQuery, setCommandQuery] = useState('');
  const [confirmReconnect, setConfirmReconnect] = useState(false);

  const route = parseRoute(hash);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem('companion.theme', theme);
  }, [theme]);

  useEffect(() => {
    localStorage.setItem('companion.density', density);
  }, [density]);

  useEffect(() => {
    const onHash = () => {
      setHash(location.hash);
      setMenu(false);
      window.scrollTo(0, 0);
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandQuery('');
        setModal('command');
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  function changeTheme(value: string) {
    setTheme(value === 'light' ? 'light' : 'dark');
  }

  function changeDensity(value: string) {
    setDensity(value === 'compact' ? 'compact' : 'comfortable');
  }

  return {
    hash,
    route,
    collapsed,
    setCollapsed,
    menu,
    setMenu,
    theme,
    setTheme,
    changeTheme,
    density,
    setDensity,
    changeDensity,
    modal,
    setModal,
    commandQuery,
    setCommandQuery,
    confirmReconnect,
    setConfirmReconnect,
  };
}
