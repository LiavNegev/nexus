export function HeadingWidget({ text }: { text: string }) {
  return (
    <div className="flex h-full items-center px-1">
      <h2 className="truncate text-lg font-bold">{text}</h2>
    </div>
  );
}
