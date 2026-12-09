import { Heading } from '../components/Heading';
import { Card } from '../components/ui/card';
import { Journal } from '../components/Journal';

export interface ActivityPageProps {
  events: unknown[];
}

export function ActivityPage({ events }: ActivityPageProps) {
  return (
    <>
      <Heading title="История" description="Журнал событий устройства." />
      <Card>
        <Journal events={events} />
      </Card>
    </>
  );
}
