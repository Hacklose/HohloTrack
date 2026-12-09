import { Card } from '../ui/card';
import { Button } from '../ui/button';

export function ControlTile({
  typeValue,
  onTypeChange,
  onGlobal,
  onType,
}: {
  typeValue: string;
  onTypeChange: (v: string) => void;
  onGlobal: (action: string) => void;
  onType: () => void;
}) {
  return (
    <Card className="tile">
      <h3>Управление</h3>
      <div className="tile-btnrow">
        <Button onClick={() => onGlobal('back')}>Назад</Button>
        <Button onClick={() => onGlobal('home')}>Домой</Button>
        <Button onClick={() => onGlobal('recents')}>Recent</Button>
      </div>
      <div className="tile-inputrow">
        <input
          className="input"
          value={typeValue}
          onChange={(e) => onTypeChange(e.target.value)}
          placeholder="Текст для ввода"
        />
        <Button onClick={onType}>Ввести</Button>
      </div>
    </Card>
  );
}
