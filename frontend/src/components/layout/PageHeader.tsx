type Props = { eyebrow?: string; title: string; description?: string };

export function PageHeader({ eyebrow, title, description }: Props) {
  return (
    <div className="mb-8">
      {eyebrow && (
        <p className="mb-1 text-sm text-muted-foreground">{eyebrow}</p>
      )}
      <h1 className="text-3xl font-medium tracking-tight">{title}</h1>
      {description && (
        <p className="mt-2 text-sm text-muted-foreground">{description}</p>
      )}
    </div>
  );
}
