export function PageIntro({ title, lead }: { title: string; lead: string }) {
  return (
    <div className="flex max-w-3xl flex-col gap-2">
      <h1 className="text-3xl font-semibold tracking-tight">{title}</h1>
      <p className="text-muted-foreground">{lead}</p>
    </div>
  );
}
