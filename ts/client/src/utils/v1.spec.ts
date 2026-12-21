import { expect } from 'chai';
import {
  ComputeBudgetProgram,
  Keypair,
  SystemProgram,
  TransactionInstruction,
} from '@solana/web3.js';
import {
  compileTransactionMessage,
  decompileTransactionMessage,
  getCompiledTransactionMessageDecoder,
  getCompiledTransactionMessageEncoder,
} from '@solana/kit';
import {
  type BuildV1TransactionMessageInput,
  buildV1TransactionMessage,
  MAX_V1_INSTRUCTIONS,
  MAX_V1_LOADED_ACCOUNTS_DATA_SIZE,
} from './v1';

const BLOCKHASH = 'GqdFtdM7zzWw33YyHtBNwPhyBsdYKcfm9gT47bWnbHvs';

type TestInput = Omit<BuildV1TransactionMessageInput, 'instructions'> & {
  instructions: TransactionInstruction[];
};

function getInput(): TestInput {
  const payer = Keypair.generate().publicKey;
  return {
    blockhash: BLOCKHASH,
    instructions: [
      SystemProgram.transfer({
        fromPubkey: payer,
        lamports: 1,
        toPubkey: Keypair.generate().publicKey,
      }),
    ],
    lastValidBlockHeight: 123,
    payer,
    resourceConfig: {
      computeUnitLimit: 300_000,
      computeUnitPriceMicroLamports: 1_001,
      loadedAccountsDataSizeLimit: 64 * 1024,
    },
  };
}

describe('buildV1TransactionMessage', () => {
  it('creates an unsigned V1 message with native resource configuration', () => {
    const input = getInput();
    const message = buildV1TransactionMessage(input);

    expect(message.version).to.equal(1);
    expect(message.feePayer.address).to.equal(input.payer.toBase58());
    expect(message.lifetimeConstraint.blockhash).to.equal(BLOCKHASH);
    expect(message.lifetimeConstraint.lastValidBlockHeight).to.equal(123n);
    expect(message.instructions).to.have.length(1);
    expect(message.config).to.deep.equal({
      computeUnitLimit: 300_000,
      loadedAccountsDataSizeLimit: 64 * 1024,
      priorityFeeLamports: 301n,
    });

    const compiled = compileTransactionMessage(message);
    const wireBytes = getCompiledTransactionMessageEncoder().encode(compiled);
    const decoded = getCompiledTransactionMessageDecoder().decode(wireBytes);
    expect(decoded.version).to.equal(1);
    if (decoded.version === 1) {
      expect(decompileTransactionMessage(decoded).config).to.deep.equal(
        message.config,
      );
    }
  });

  it('preserves total lamports and defaults to zero without a price', () => {
    const input = getInput();
    const limits = {
      computeUnitLimit: 300_000,
      loadedAccountsDataSizeLimit: 65_536,
    };
    for (const priorityFeeLamports of [undefined, 0n, 123n]) {
      const message = buildV1TransactionMessage({
        ...input,
        resourceConfig: { ...limits, priorityFeeLamports },
      });
      expect(message.config?.priorityFeeLamports).to.equal(
        priorityFeeLamports ?? 0n,
      );
    }
  });

  it('rejects legacy compute budget instructions in a V1 message', () => {
    const input = getInput();
    input.instructions.push(
      ComputeBudgetProgram.setComputeUnitLimit({ units: 1 }),
    );

    expect(() => buildV1TransactionMessage(input)).to.throw(
      'resourceConfig instead of ComputeBudgetProgram',
    );
  });

  it('rejects conflicting and out-of-range V1 resource configuration', () => {
    const input = getInput();
    expect(() =>
      buildV1TransactionMessage({
        ...input,
        resourceConfig: {
          ...input.resourceConfig,
          priorityFeeLamports: 1n,
        },
      }),
    ).to.throw('either priorityFeeLamports or computeUnitPriceMicroLamports');
    expect(() =>
      buildV1TransactionMessage({
        ...input,
        resourceConfig: {
          ...input.resourceConfig,
          loadedAccountsDataSizeLimit: MAX_V1_LOADED_ACCOUNTS_DATA_SIZE + 1,
        },
      }),
    ).to.throw('loadedAccountsDataSizeLimit');
    expect(() =>
      buildV1TransactionMessage({
        ...input,
        resourceConfig: {
          ...input.resourceConfig,
          priorityFeeLamports: 1 as unknown as bigint,
          computeUnitPriceMicroLamports: undefined,
        },
      }),
    ).to.throw('priorityFeeLamports must be a u64');
  });

  it('rejects an empty message and instruction data beyond the V1 wire limit', () => {
    const input = getInput();
    expect(() =>
      buildV1TransactionMessage({ ...input, instructions: [] }),
    ).to.throw('at least one instruction');
    expect(() =>
      buildV1TransactionMessage({
        ...input,
        instructions: [
          new TransactionInstruction({
            data: Buffer.alloc(10_000),
            keys: [],
            programId: SystemProgram.programId,
          }),
        ],
      }),
    ).to.throw();
  });

  it('rejects more instructions than the V1 compiler accepts', () => {
    const input = getInput();
    const instructions = Array.from(
      { length: MAX_V1_INSTRUCTIONS + 1 },
      () => input.instructions[0],
    );
    expect(() =>
      buildV1TransactionMessage({ ...input, instructions }),
    ).to.throw(`at most ${MAX_V1_INSTRUCTIONS} instructions`);
  });
});
