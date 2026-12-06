import { CartoonChildArt, NatureArt } from './NurseryIllustrations';

export function AmbientNurseryArt() {
  return <div className="ambient-nursery-art" aria-hidden="true">
    <NatureArt className="ambient-nature-art" />
    <CartoonChildArt className="ambient-cartoon-art" />
  </div>;
}
