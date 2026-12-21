import { expect } from 'chai';
import { Keypair, PublicKey } from '@solana/web3.js';
import { getAssociatedTokenAddress } from './utils';
import { getProgramDerivedPublicKey } from './utils/pda';
import { rejects } from 'assert';
import {
  ASSOCIATED_TOKEN_PROGRAM_ID,
  TOKEN_PROGRAM_ID,
  TOKEN_2022_PROGRAM_ID,
} from './utils/spl';

describe('Solana Kit address derivation', () => {
  const programId = Keypair.fromSeed(
    Uint8Array.from({ length: 32 }, (_, i) => i),
  ).publicKey;
  const seed = Uint8Array.from({ length: 32 }, (_, i) => 255 - i);

  it('matches web3.js PDA derivation', async () => {
    const expected = await PublicKey.findProgramAddress(
      [seed, Buffer.from('mango')],
      programId,
    );
    const actual = await getProgramDerivedPublicKey(programId, [seed, 'mango']);

    expect(actual.equals(expected[0])).to.equal(true);
  });

  it('derives the associated token address with Kit', async () => {
    const owner = Keypair.fromSeed(
      Uint8Array.from({ length: 32 }, () => 1),
    ).publicKey;
    const mint = Keypair.fromSeed(
      Uint8Array.from({ length: 32 }, () => 2),
    ).publicKey;
    const [expected] = await PublicKey.findProgramAddress(
      [owner.toBytes(), TOKEN_PROGRAM_ID.toBytes(), mint.toBytes()],
      ASSOCIATED_TOKEN_PROGRAM_ID,
    );

    expect(
      (await getAssociatedTokenAddress(mint, owner)).equals(expected),
    ).to.equal(true);
  });

  it('respects the off-curve policy for Token-2022 owners', async () => {
    const [owner] = await PublicKey.findProgramAddress([seed], programId);
    const mint = programId;
    const [expected] = await PublicKey.findProgramAddress(
      [owner.toBytes(), TOKEN_2022_PROGRAM_ID.toBytes(), mint.toBytes()],
      ASSOCIATED_TOKEN_PROGRAM_ID,
    );
    const actual = await getAssociatedTokenAddress(
      mint,
      owner,
      true,
      TOKEN_2022_PROGRAM_ID,
    );
    expect(actual.equals(expected)).to.equal(true);
    await rejects(
      getAssociatedTokenAddress(mint, owner, false, TOKEN_2022_PROGRAM_ID),
      /TokenOwnerOffCurve/,
    );
  });
});
