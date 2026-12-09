import type { DeviceDiagnostic } from '../api';
import { Button } from '../components/ui/button';
import { Heading } from '../components/Heading';
import { DeviceTable } from '../components/DeviceTable';

export interface DevicesPageProps {
  devices: DeviceDiagnostic[];
}

export function DevicesPage({ devices }: DevicesPageProps) {
  return (
    <>
      <Heading
        title="Устройства"
        description="Сопряжённые устройства и их состояние."
        action={
          <Button asChild variant="default">
            <a href="#/connect">+ Подключить устройство</a>
          </Button>
        }
      />
      <DeviceTable devices={devices} />
    </>
  );
}
