export type PanelProps = {
  baseUrl: string;
  token: string;
  onLogout: () => void;
};

export type TextEntry = { id: number; text: string };
export type NotifyEntry = { id: number; app: string; title: string; body: string; time: string };
export type ClipEntry = { id: number; label: string; text: string };
export type LocEntry = { id: number; lat: number; lon: number; age: number };
export type SmsEntry = { id: number; address: string; body: string; time: string };
export type Recording = { chunks: string[]; seconds: number };
export type PendingFile = { action: 'view' | 'download'; name: string };
export type ActiveSession = { id: string; mode: string };
