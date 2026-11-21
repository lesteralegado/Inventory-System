export function needsApproval(
  change: number,
  onHand: bigint,
  units: number,
  percent: number,
) {
  const magnitude = BigInt(Math.abs(change));
  return (
    magnitude > BigInt(units) && magnitude * 100n > onHand * BigInt(percent)
  );
}
