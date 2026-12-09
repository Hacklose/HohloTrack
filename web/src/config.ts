import {
  LayoutDashboard,
  Smartphone,
  History,
  Settings as Gear,
  MonitorSmartphone,
} from 'lucide-react';

export const NAV = [
  ['dashboard', 'Обзор', LayoutDashboard],
  ['devices', 'Устройства', Smartphone],
  ['connect', 'Подключение', MonitorSmartphone],
  ['activity', 'История', History],
  ['settings', 'Настройки', Gear],
] as const;

export const MODES = [
  ['screen', 'Экран'],
  ['camera', 'Камера'],
  ['mic', 'Микрофон'],
  ['control', 'Управление'],
  ['files', 'Файлы'],
  ['sms', 'SMS'],
  ['contacts', 'Контакты'],
  ['history', 'Браузер'],
] as const;
