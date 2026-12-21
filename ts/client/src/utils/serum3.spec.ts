import { expect } from 'chai';
import { Keypair, PublicKey } from '@solana/web3.js';
import { deriveSerum3Index, orderSerum3OpenOrders } from './serum3';

describe('Serum market index', () => {
  it('uses a two-byte little-endian reservation index', async () => {
    const group = Keypair.fromSeed(new Uint8Array(32).fill(6)).publicKey;
    const program = Keypair.fromSeed(new Uint8Array(32).fill(7)).publicKey;
    const [expected] = await PublicKey.findProgramAddress(
      [Buffer.from('Serum3Index'), group.toBytes(), Buffer.from([0x34, 0x12])],
      program,
    );
    const actual = await deriveSerum3Index(program, group, 0x1234);
    expect(actual.equals(expected)).to.equal(true);
  });
});

describe('Serum event queue ordering', () => {
  it('uses the same swapped-u64 ordering without mutating its input', () => {
    const openOrders = [1, 2, 3].map(
      (seed) =>
        Keypair.fromSeed(Uint8Array.from({ length: 32 }, () => seed)).publicKey,
    );
    const original = [...openOrders];
    const expected = [...openOrders].sort((a, b) =>
      Buffer.from(a.toBytes())
        .swap64()
        .compare(Buffer.from(b.toBytes()).swap64()),
    );

    expect(orderSerum3OpenOrders(openOrders).map(String)).to.deep.equal(
      expected.map(String),
    );
    expect(openOrders.map(String)).to.deep.equal(original.map(String));
  });
});
