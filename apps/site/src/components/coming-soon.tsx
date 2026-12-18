import { Card, CardContent } from '@vulh/dsys';

export function ComingSoon({ text }: { text: string }) {
  return (
    <Card>
      <CardContent className="text-sm text-muted-foreground">{text}</CardContent>
    </Card>
  );
}
