import { Card } from './ui/card';

export function Metric({ label, value, detail }: { label: string; value: string; detail: string }) {
  return (
    <Card className="metric">
      <small>{label}</small>
      <strong>{value}</strong>
      <small>{detail}</small>
    </Card>
  );
}
