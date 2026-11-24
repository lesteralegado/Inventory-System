export function LoadingRows({ label }: { label: string }) {
  return (
    <div className="loading-rows" role="status">
      <span>Loading {label}…</span>
      <div aria-hidden="true">
        <i />
        <i />
        <i />
      </div>
    </div>
  );
}
