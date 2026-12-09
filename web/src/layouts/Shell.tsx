import type { ReactNode } from 'react';
import { Menu, PanelLeftClose, LogOut, Search, HelpCircle } from 'lucide-react';
import { NAV } from '../config';
import { Button } from '../components/ui/button';
import { Brand } from '../components/Brand';
import type { AppSettings } from '../hooks/useAppSettings';

export interface ShellProps {
  settings: AppSettings;
  content: ReactNode;
  onLogout: () => void;
  failed: boolean;
  hasData: boolean;
  closedReason: string | null;
  channelClosed: string | null;
  shot: string | null;
  onCloseShot: () => void;
  imagePreview: string | null;
  imagePreviewName: string;
  onCloseImagePreview: () => void;
}

export function Shell({
  settings,
  content,
  onLogout,
  failed,
  hasData,
  closedReason,
  channelClosed,
  shot,
  onCloseShot,
  imagePreview,
  imagePreviewName,
  onCloseImagePreview,
}: ShellProps) {
  return (
    <>
      <div
        className={
          'shell'
          + (settings.collapsed ? ' collapsed' : '')
          + (settings.menu ? ' menu-open' : '')
          + (settings.density === 'compact' ? ' compact' : '')
        }
      >
        <aside className="sidebar">
          <Brand />
          <nav className="nav" aria-label="Основное меню">
            <p className="nav-label">WORKSPACE</p>
            {NAV.map(([id, label, Icon]) => (
              <a
                key={id}
                href={'#/' + id}
                className={id === settings.route.page ? 'active' : ''}
                aria-current={id === settings.route.page ? 'page' : undefined}
                title={label}
              >
                <Icon size={16} />
                <span>{label}</span>
              </a>
            ))}
            <Button variant="ghost" onClick={() => settings.setCollapsed(!settings.collapsed)} aria-label="Свернуть меню">
              <PanelLeftClose size={16} />
              {!settings.collapsed && <span>Свернуть</span>}
            </Button>
          </nav>
          <div className="account">
            <a href="#/settings">Мой аккаунт</a>
            <small>Сопряжённое устройство</small>
          </div>
        </aside>
        <div className="main">
          <header className="topbar">
            <div className="row">
              <Button className="mobile-toggle" variant="ghost" aria-label="Открыть меню" onClick={() => settings.setMenu(!settings.menu)}>
                <Menu size={16} />
              </Button>
              <span className="crumb">
                Рабочее пространство / {NAV.find((n) => n[0] === settings.route.page)?.[1] || 'Обзор'}
              </span>
            </div>
            <div className="top-actions">
              <Button variant="ghost" onClick={() => { settings.setCommandQuery(''); settings.setModal('command'); }}>
                <Search size={16} /> Поиск <span className="kbd">Ctrl K</span>
              </Button>
              <Button variant="ghost" className="help" onClick={() => settings.setModal('help')}>
                <HelpCircle size={16} /> Помощь
              </Button>
              <Button variant="ghost" onClick={onLogout}>
                <LogOut size={16} /> Выйти
              </Button>
            </div>
          </header>
          <main className="content">
            {failed && hasData && (
              <p role="alert" className="panel-error">Связь потеряна. Повторная попытка выполняется автоматически.</p>
            )}
            {closedReason !== null && <p role="status" className="placeholder">{closedReason}</p>}
            {channelClosed !== null && <p role="status" className="placeholder">Канал: {channelClosed}</p>}
            {content}
          </main>
        </div>
      </div>

      {shot !== null && (
        <div role="dialog" aria-label="Скриншот" className="overlay" onClick={onCloseShot}>
          <img src={shot} alt="Скриншот устройства" />
        </div>
      )}

      {imagePreview !== null && (
        <div role="dialog" aria-label="Просмотр файла" className="overlay" onClick={onCloseImagePreview}>
          <img src={imagePreview} alt={imagePreviewName} />
        </div>
      )}

      {settings.modal !== null && (
        <div className="modal-backdrop" onClick={() => settings.setModal(null)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <div className="row">
              <h3>{settings.modal === 'command' ? 'Быстрый переход' : 'О приложении'}</h3>
              <Button variant="ghost" onClick={() => settings.setModal(null)}>Закрыть</Button>
            </div>
            {settings.modal === 'command' ? (
              <>
                <input
                  autoFocus
                  className="input"
                  style={{ marginTop: 12, width: '100%' }}
                  aria-label="Найти раздел"
                  value={settings.commandQuery}
                  onChange={(e) => settings.setCommandQuery(e.target.value)}
                />
                <div className="command-list">
                  {NAV.filter((n) => n[1].toLowerCase().includes(settings.commandQuery.toLowerCase())).map(([id, label, Icon]) => (
                    <a key={id} href={'#/' + id} onClick={() => settings.setModal(null)}>
                      <Icon size={16} /> {label}
                    </a>
                  ))}
                </div>
              </>
            ) : (
              <p className="note" style={{ marginTop: 12 }}>
                HohloTrack — панель управления сопряжённым Android-устройством: экран, камера, микрофон, файлы, SMS, контакты, браузер и записи звонков. Доступ — по коду сопряжения на локальном сервере. Отдельных аккаунтов нет: роль профиля выполняет сопряжение.
              </p>
            )}
          </div>
        </div>
      )}
    </>
  );
}
