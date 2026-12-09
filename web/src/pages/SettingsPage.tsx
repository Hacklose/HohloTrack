import { Button } from '../components/ui/button';
import { Card } from '../components/ui/card';
import { Heading } from '../components/Heading';
import type { AppSettings } from '../hooks/useAppSettings';

export interface SettingsPageProps {
  settings: AppSettings;
  onLogout: () => void;
}

export function SettingsPage({ settings, onLogout }: SettingsPageProps) {
  return (
    <>
      <Heading title="Настройки" description="Локальные предпочтения интерфейса." />
      <div className="settings">
        <Card className="stack">
          <h2>Внешний вид</h2>
          <label>
            Тема
            <select value={settings.theme} onChange={(e) => settings.changeTheme(e.target.value)}>
              <option value="dark">Тёмная MONO</option>
              <option value="light">Светлая</option>
            </select>
          </label>
          <label>
            Плотность таблиц
            <select value={settings.density} onChange={(e) => settings.changeDensity(e.target.value)}>
              <option value="comfortable">Обычная</option>
              <option value="compact">Компактная</option>
            </select>
          </label>
        </Card>
        <Card className="stack">
          <h2>Сеанс</h2>
          <p>Сопряжение выполнено. Выйти — значит удалить локальный токен и вернуться к подключению.</p>
          <div>
            <Button variant="danger" onClick={onLogout}>Выйти</Button>
          </div>
        </Card>
      </div>
    </>
  );
}
