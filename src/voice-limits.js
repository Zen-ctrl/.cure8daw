// At most five minutes at standard session rates. Cap each output WAV at
// ~55 MiB at higher rates to bound worker memory and project growth.
export function sketchSeconds(rate) {
  return Math.min(300, Math.floor(14400000 / rate))
}
