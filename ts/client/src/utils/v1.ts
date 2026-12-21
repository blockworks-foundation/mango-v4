import type {
  Instruction,
  TransactionMessage,
  TransactionMessageWithBlockhashLifetime,
  TransactionMessageWithFeePayer,
  TransactionMessageWithinSizeLimit,
} from '@solana/kit';
import {
  AccountRole,
  address,
  assertIsTransactionMessageWithinSizeLimit,
  blockhash,
} from '@solana/kit';
import {
  ComputeBudgetProgram,
  PublicKey,
  TransactionInstruction,
} from '@solana/web3.js';

/** The largest compute-unit limit accepted by a V1 transaction. */
export const MAX_V1_COMPUTE_UNITS = 1_400_000;

/** The largest loaded account-data limit accepted by a V1 transaction. */
export const MAX_V1_LOADED_ACCOUNTS_DATA_SIZE = 64 * 1024 * 1024;

/** The maximum number of instructions accepted by the current V1 compiler. */
export const MAX_V1_INSTRUCTIONS = 64;

const MAX_U64 = 0xffff_ffff_ffff_ffffn;

/** A V1 message ready for an application-specific signing flow. */
export type MangoV1TransactionMessage = Extract<
  TransactionMessage,
  { version: 1 }
> &
  TransactionMessageWithBlockhashLifetime &
  TransactionMessageWithFeePayer &
  TransactionMessageWithinSizeLimit;

type TransactionConfig = NonNullable<MangoV1TransactionMessage['config']>;
type ResourceLimits = Required<
  Pick<TransactionConfig, 'computeUnitLimit' | 'loadedAccountsDataSizeLimit'>
>;

/**
 * Resource settings for a native V1 message.
 *
 * V1 transactions do not inherit compute or loaded-account-data defaults from
 * legacy compute-budget instructions. Both limits are required explicitly.
 */
export type V1TransactionResourceConfig = Readonly<
  ResourceLimits &
    Pick<TransactionConfig, 'priorityFeeLamports'> & {
      computeUnitPriceMicroLamports?: number;
    }
>;

/** The inputs required to construct an unsigned native V1 transaction message. */
export type BuildV1TransactionMessageInput = Readonly<{
  blockhash: string;
  instructions: readonly TransactionInstruction[];
  lastValidBlockHeight: bigint | number;
  payer: PublicKey;
  resourceConfig: V1TransactionResourceConfig;
}>;

function getAccountRole(isSigner: boolean, isWritable: boolean): AccountRole {
  if (isSigner) {
    return isWritable
      ? AccountRole.WRITABLE_SIGNER
      : AccountRole.READONLY_SIGNER;
  }
  return isWritable ? AccountRole.WRITABLE : AccountRole.READONLY;
}

function toV1Instruction(instruction: TransactionInstruction): Instruction {
  return {
    accounts: instruction.keys.map(({ isSigner, isWritable, pubkey }) => ({
      address: address(pubkey.toBase58()),
      role: getAccountRole(isSigner, isWritable),
    })),
    data: new Uint8Array(instruction.data),
    programAddress: address(instruction.programId.toBase58()),
  };
}

function getV1ResourceConfig({
  computeUnitLimit,
  computeUnitPriceMicroLamports,
  loadedAccountsDataSizeLimit,
  priorityFeeLamports,
}: V1TransactionResourceConfig): ResourceLimits &
  Required<Pick<TransactionConfig, 'priorityFeeLamports'>> {
  if (
    !Number.isInteger(computeUnitLimit) ||
    computeUnitLimit < 1 ||
    computeUnitLimit > MAX_V1_COMPUTE_UNITS
  ) {
    throw new RangeError(
      `computeUnitLimit must be an integer between 1 and ${MAX_V1_COMPUTE_UNITS}`,
    );
  }
  if (
    !Number.isInteger(loadedAccountsDataSizeLimit) ||
    loadedAccountsDataSizeLimit < 1 ||
    loadedAccountsDataSizeLimit > MAX_V1_LOADED_ACCOUNTS_DATA_SIZE
  ) {
    throw new RangeError(
      `loadedAccountsDataSizeLimit must be an integer between 1 and ${MAX_V1_LOADED_ACCOUNTS_DATA_SIZE}`,
    );
  }
  if (
    priorityFeeLamports !== undefined &&
    computeUnitPriceMicroLamports !== undefined
  ) {
    throw new RangeError(
      'Specify either priorityFeeLamports or computeUnitPriceMicroLamports, not both',
    );
  }
  if (priorityFeeLamports !== undefined) {
    if (
      typeof priorityFeeLamports !== 'bigint' ||
      priorityFeeLamports < 0n ||
      priorityFeeLamports > MAX_U64
    ) {
      throw new RangeError('priorityFeeLamports must be a u64');
    }
  }
  if (computeUnitPriceMicroLamports !== undefined) {
    if (
      !Number.isSafeInteger(computeUnitPriceMicroLamports) ||
      computeUnitPriceMicroLamports < 0
    ) {
      throw new RangeError(
        'computeUnitPriceMicroLamports must be a non-negative safe integer',
      );
    }
    priorityFeeLamports =
      (BigInt(computeUnitPriceMicroLamports) * BigInt(computeUnitLimit) +
        999_999n) /
      1_000_000n;
    if (priorityFeeLamports > MAX_U64) {
      throw new RangeError('computed priority fee must be a u64');
    }
  }
  return {
    computeUnitLimit,
    loadedAccountsDataSizeLimit,
    priorityFeeLamports: priorityFeeLamports ?? 0n,
  };
}

function toLastValidBlockHeight(value: bigint | number): bigint {
  if (typeof value === 'bigint') {
    if (value < 0n) {
      throw new RangeError('lastValidBlockHeight must be non-negative');
    }
    return value;
  }
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new RangeError(
      'lastValidBlockHeight must be a non-negative safe integer',
    );
  }
  return BigInt(value);
}

/**
 * Builds an unsigned native V1 message from Mango's existing web3.js
 * instructions. Callers retain control of the V1 signing and submission flow.
 *
 * V1 messages use header configuration for compute limits and priority fees.
 * Reject legacy ComputeBudget instructions so their settings cannot be silently
 * ignored when converting a transaction.
 */
export function buildV1TransactionMessage({
  blockhash: recentBlockhash,
  instructions,
  lastValidBlockHeight,
  payer,
  resourceConfig,
}: BuildV1TransactionMessageInput): MangoV1TransactionMessage {
  if (instructions.length === 0) {
    throw new RangeError('V1 messages require at least one instruction');
  }
  if (instructions.length > MAX_V1_INSTRUCTIONS) {
    throw new RangeError(
      `V1 messages support at most ${MAX_V1_INSTRUCTIONS} instructions`,
    );
  }
  if (
    instructions.some((instruction) =>
      instruction.programId.equals(ComputeBudgetProgram.programId),
    )
  ) {
    throw new Error(
      'V1 messages use resourceConfig instead of ComputeBudgetProgram instructions',
    );
  }

  const config = getV1ResourceConfig(resourceConfig);
  // Kit 6.9 supports V1 compilation, but its empty-message factory only
  // accepts legacy and V0. Construct the typed V1 message with inline accounts.
  const message = Object.freeze({
    version: 1,
    feePayer: Object.freeze({ address: address(payer.toBase58()) }),
    lifetimeConstraint: Object.freeze({
      blockhash: blockhash(recentBlockhash),
      lastValidBlockHeight: toLastValidBlockHeight(lastValidBlockHeight),
    }),
    instructions: Object.freeze(instructions.map(toV1Instruction)),
    config: Object.freeze(config),
  } satisfies Omit<
    MangoV1TransactionMessage,
    keyof TransactionMessageWithinSizeLimit
  >);
  assertIsTransactionMessageWithinSizeLimit(message);
  return message;
}
