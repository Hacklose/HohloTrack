import { Card } from '../ui/card';
import { Button } from '../ui/button';
import { formatBytes } from '../../utils';
import type { FileRow } from '../../frames';

export function FilesTile({
  files,
  onView,
  onDownload,
}: {
  files: FileRow[];
  onView: (f: FileRow) => void;
  onDownload: (f: FileRow) => void;
}) {
  return (
    <Card className="tile">
      <h3>Файлы</h3>
      {files.length === 0 ? (
        <p className="placeholder">нет данных</p>
      ) : (
        <ul className="file-list">
          {files.map((f, i) => (
            <li key={`f-${i}`} className="file-item">
              <span className="file-name" title={f.uri}>{f.name || f.uri || '(без имени)'}</span>
              <span className="file-size">{formatBytes(f.size)}</span>
              {f.mime.startsWith('image/') && (
                <Button onClick={() => onView(f)}>Показать</Button>
              )}
              <Button onClick={() => onDownload(f)}>Скачать</Button>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
