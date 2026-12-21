import { AnchorProvider } from '@coral-xyz/anchor';
import {
  ComputeBudgetProgram,
  Connection,
  PublicKey,
  SystemProgram,
  TransactionMessage,
  TransactionInstruction,
  RpcResponseAndContext,
  SimulatedTransactionResponse,
  VersionedTransaction,
} from '@solana/web3.js';
import { strict as assert } from 'node:assert';
import { sendTransaction, SendTransactionOpts } from './rpc';

const payer = new PublicKey(new Uint8Array(32).fill(7));
const latestBlockhash = {
  blockhash: PublicKey.default.toBase58(),
  lastValidBlockHeight: 50,
  slot: 1,
};
const transfer = SystemProgram.transfer({
  fromPubkey: payer,
  toPubkey: PublicKey.default,
  lamports: 1,
});
const limit = (units: number): TransactionInstruction =>
  ComputeBudgetProgram.setComputeUnitLimit({ units });

async function prepare(
  opts: SendTransactionOpts,
  usage: number | undefined,
  explicit = false,
  err: string | null = null,
  instructionCount = 1,
): Promise<{
  simulated?: VersionedTransaction;
  prepared: VersionedTransaction;
}> {
  const connection = new Connection('https://rpc.invalid');
  let simulated: VersionedTransaction | undefined;
  connection.simulateTransaction = async (
    tx,
  ): Promise<RpcResponseAndContext<SimulatedTransactionResponse>> => {
    assert(tx instanceof VersionedTransaction);
    simulated = tx;
    if (err === 'offline') throw new Error('RPC unavailable');
    return {
      context: { slot: 1 },
      value: { err, logs: null, unitsConsumed: usage },
    };
  };
  const stop = new Error('stop at wallet');
  let prepared: VersionedTransaction | undefined;
  const provider = new AnchorProvider(
    connection,
    {
      publicKey: payer,
      async signTransaction(tx): Promise<never> {
        assert(tx instanceof VersionedTransaction);
        prepared = tx;
        throw stop;
      },
      async signAllTransactions(): Promise<never> {
        throw new Error('unexpected signing');
      },
    },
    {},
  );
  const ixs = Array<TransactionInstruction>(instructionCount).fill(transfer);
  if (explicit) ixs.unshift(limit(250_000));
  try {
    await sendTransaction(provider, ixs, [], { ...opts, latestBlockhash });
  } catch (error) {
    if (error !== stop) throw error;
  }
  assert(prepared);
  return { simulated, prepared };
}

describe('transaction compute estimation', () => {
  it('simulates before signing and updates only the automatic limit', async () => {
    const { simulated, prepared } = await prepare(
      { estimateComputeUnitLimit: true, prioritizationFee: 100 },
      100_001,
    );
    assert(simulated);
    const before = TransactionMessage.decompile(simulated.message);
    const after = TransactionMessage.decompile(prepared.message);
    assert.deepEqual(before.instructions[1], limit(300_000));
    assert.deepEqual(after.instructions[1], limit(110_002));
    assert.deepEqual(
      after.instructions[0],
      ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 100 }),
    );
    assert.deepEqual(after.instructions[2], before.instructions[2]);
    assert.equal(after.recentBlockhash, latestBlockhash.blockhash);
  });

  it('leaves explicit and default limits alone without an extra RPC call', async () => {
    for (const explicit of [true, false]) {
      const { simulated, prepared } = await prepare(
        { estimateComputeUnitLimit: explicit },
        100_001,
        explicit,
      );
      assert.equal(simulated, undefined);
      assert.deepEqual(
        TransactionMessage.decompile(prepared.message).instructions[0],
        limit(explicit ? 250_000 : 300_000),
      );
    }
  });

  it('caps the adjusted limit at the transaction maximum for large batches', async () => {
    const { prepared } = await prepare(
      { estimateComputeUnitLimit: true },
      1_350_000,
      false,
      null,
      6,
    );
    assert.deepEqual(
      TransactionMessage.decompile(prepared.message).instructions[0],
      limit(1_400_000),
    );
  });

  it('never increases the automatic limit or trusts an incomplete simulation', async () => {
    for (const [usage, err] of [
      [299_999, null],
      [undefined, null],
      [0, null],
      [100, 'BlockhashNotFound'],
      [100, 'offline'],
    ] as const) {
      const { simulated, prepared } = await prepare(
        { estimateComputeUnitLimit: true },
        usage,
        false,
        err,
      );
      assert(simulated);
      assert.deepEqual(prepared.message, simulated.message);
    }
  });
});
