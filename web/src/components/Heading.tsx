import type { ReactNode } from 'react';

export function Heading({ title, description, action }: { title: string; description: string; action?: ReactNode }) {
  return (
    <div className="heading">
      <div>
        <h1>{title}</h1>
        <p>{description}</p>
      </div>
      {action}
    </div>
  );
}
