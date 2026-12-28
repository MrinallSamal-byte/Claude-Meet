export const RADIUS_KM = 5;
export const FEE = 40;

export function deliveryFee(distanceKm) {
  if (distanceKm > RADIUS_KM) return null; // too far
  return FEE;
}
