import { PublicKey } from '@solana/web3.js';
import { getProgramDerivedPublicKey } from './pda';

export function deriveSerum3Index(
  programId: PublicKey,
  group: PublicKey,
  marketIndex: number,
): Promise<PublicKey> {
  const marketIndexBuf = Buffer.alloc(2);
  marketIndexBuf.writeUInt16LE(marketIndex);
  return getProgramDerivedPublicKey(programId, [
    'Serum3Index',
    group.toBytes(),
    marketIndexBuf,
  ]);
}

// Serum compares the four little-endian u64 words in order.
export function orderSerum3OpenOrders(
  openOrders: ReadonlyArray<PublicKey>,
): PublicKey[] {
  return openOrders
    .map((openOrders) => ({
      openOrders,
      sortKey: Buffer.from(openOrders.toBytes()).swap64(),
    }))
    .sort((a, b) => a.sortKey.compare(b.sortKey))
    .map(({ openOrders }) => openOrders);
}
