import { address, getProgramDerivedAddress } from '@solana/kit';
import { PublicKey } from '@solana/web3.js';

/**
 * Derives a program address using Solana Kit while retaining the web3.js
 * PublicKey boundary used by the client API.
 */
export async function getProgramDerivedPublicKey(
  programId: PublicKey,
  seeds: Array<string | Uint8Array>,
): Promise<PublicKey> {
  const [derivedAddress] = await getProgramDerivedAddress({
    programAddress: address(programId.toBase58()),
    seeds,
  });

  return new PublicKey(derivedAddress);
}
