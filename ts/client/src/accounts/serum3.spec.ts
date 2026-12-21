import { expect } from 'chai';
import { Keypair, PublicKey } from '@solana/web3.js';
import BN from 'bn.js';
import { Serum3Market } from './serum3';

describe('Serum3Market', () => {
  it('derives open orders with Kit-compatible seeds', async () => {
    const programId = Keypair.fromSeed(
      Uint8Array.from({ length: 32 }, () => 3),
    ).publicKey;
    const mangoAccount = Keypair.fromSeed(
      Uint8Array.from({ length: 32 }, () => 4),
    ).publicKey;
    const market = Serum3Market.from(
      Keypair.fromSeed(Uint8Array.from({ length: 32 }, () => 5)).publicKey,
      {
        group: PublicKey.default,
        baseTokenIndex: 0,
        quoteTokenIndex: 1,
        name: Array.from(Buffer.from('SOL/USDC')),
        serumProgram: PublicKey.default,
        serumMarketExternal: PublicKey.default,
        marketIndex: 0,
        registrationTime: new BN(0),
        reduceOnly: 0,
        forceClose: 0,
        oraclePriceBand: 0,
      },
    );
    const [expected] = await PublicKey.findProgramAddress(
      [
        Buffer.from('Serum3OO'),
        mangoAccount.toBytes(),
        market.publicKey.toBytes(),
      ],
      programId,
    );

    expect(
      (await market.findOoPda(programId, mangoAccount)).equals(expected),
    ).to.equal(true);
  });
});
