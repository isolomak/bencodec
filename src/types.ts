import type { ByteEncoding } from './bytes';

/**
 * Configuration options for bencode encoding and decoding operations.
 *
 * @example
 * ```typescript
 * // Decode with string output and strict validation
 * const data = decode(buffer, { stringify: true, strict: true });
 *
 * // Decode with security limits
 * const data = decode(buffer, { maxStringLength: 1024 * 1024, maxDepth: 100 });
 * ```
 */
export interface IBencodecOptions {
	/**
	 * When `true`, returns strings instead of Buffers.
	 *
	 * - **Decoding**: String values are returned as JavaScript strings instead of Buffers.
	 *   Uses the `encoding` option (default: 'utf8') for conversion.
	 * - **Encoding**: Returns the encoded bencode data as a UTF-8 string instead of a Buffer.
	 *
	 * @default false
	 */
	stringify?: boolean;

	/**
	 * Enables strict bencode validation according to the BitTorrent specification.
	 *
	 * When `true`, the following additional validations are performed during decoding:
	 * - Dictionary keys must be in sorted (lexicographic) order
	 * - No trailing data is allowed after the decoded value
	 * - Integers and string lengths must contain at least one digit and at most one sign
	 *
	 * @default false
	 * @throws {BencodeDecodeError} With code `UNSORTED_KEYS` if dictionary keys are not sorted
	 * @throws {BencodeDecodeError} With code `TRAILING_DATA` if extra data follows the bencode value
	 * @throws {BencodeDecodeError} With code `INVALID_FORMAT` if a number has no digits or has multiple signs
	 */
	strict?: boolean;

	/**
	 * Character encoding to use when `stringify` is `true`.
	 * Only applies to decoding operations.
	 *
	 * @default 'utf8'
	 */
	encoding?: ByteEncoding;

	/**
	 * Maximum allowed length for decoded strings in bytes.
	 * Provides protection against memory exhaustion from malicious input.
	 *
	 * @throws {BencodeDecodeError} With code `MAX_SIZE_EXCEEDED` if a string exceeds this limit
	 */
	maxStringLength?: number;

	/**
	 * Maximum allowed nesting depth for lists and dictionaries.
	 * Protects against small input that uses a lot of memory. Set a lower limit for untrusted
	 * input if your code walks the result recursively, because that can overflow the call stack.
	 * `0` disables the limit. Only applies to decoding operations.
	 *
	 * @default 100000
	 * @throws {BencodeDecodeError} With code `MAX_DEPTH_EXCEEDED` if nesting exceeds this limit
	 */
	maxDepth?: number;

	/**
	 * When `true`, integers outside `Number.MIN_SAFE_INTEGER`..`Number.MAX_SAFE_INTEGER` are
	 * decoded as `bigint` without loss. Integers inside the range are always decoded as `number`.
	 *
	 * When `false`, integers outside the range are rounded to the nearest `number`, which is
	 * `Infinity` or `-Infinity` for integers beyond `Number.MAX_VALUE`.
	 *
	 * Only applies to decoding operations. The encoder accepts both `number` and `bigint`.
	 *
	 * @default false
	 * @throws {BencodeDecodeError} With code `MAX_SIZE_EXCEEDED` if an integer has more than 4300 digits
	 */
	largeIntegersAsBigInt?: boolean;
}

/**
 * Byte markers used in bencode format.
 * These are the ASCII byte values that delimit bencode data types.
 *
 * @internal
 */
export enum FLAG {
	/** Integer start marker: 'i' (0x69) - marks the beginning of an integer value */
	INTEGER = 0x69,
	/** String length delimiter: ':' (0x3a) - separates string length from content */
	STR_DELIMITER = 0x3a,
	/** List start marker: 'l' (0x6c) - marks the beginning of a list */
	LIST = 0x6c,
	/** Dictionary start marker: 'd' (0x64) - marks the beginning of a dictionary */
	DICTIONARY = 0x64,
	/** End marker: 'e' (0x65) - marks the end of integers, lists, and dictionaries */
	END = 0x65,
	/** Minus sign: '-' (0x2d) - used for negative integers */
	MINUS = 0x2d,
	/** Plus sign: '+' (0x2b) - non-standard extension, silently ignored during decoding */
	PLUS = 0x2b,
	/** Decimal point: '.' (0x2e) - non-standard extension for floats, fractional part is truncated */
	DOT = 0x2e,
}

/**
 * A decoded bencode list (array of decoded values).
 *
 * @typeParam Integer - The type of decoded integers, see {@link BencodeDecodedValue}.
 *
 * @see {@link BencodeDecodedValue} for possible element types
 */
export type BencodeDecodedList<Integer = number> = Array<BencodeDecodedValue<Integer>>;

/**
 * A decoded bencode dictionary (object with string keys and decoded values).
 *
 * Keys are always strings (decoded from bencode byte strings).
 *
 * @typeParam Integer - The type of decoded integers, see {@link BencodeDecodedValue}.
 *
 * @see {@link BencodeDecodedValue} for possible value types
 */
export type BencodeDecodedDictionary<Integer = number> = { [key: string]: BencodeDecodedValue<Integer> };

/**
 * Union type representing all possible values returned by the decoder.
 *
 * - `Integer` - Decoded bencode integers
 * - `Uint8Array` - Decoded bencode strings (when `stringify: false`, the default)
 * - `string` - Decoded bencode strings (when `stringify: true`)
 * - `BencodeDecodedList` - Decoded bencode lists
 * - `BencodeDecodedDictionary` - Decoded bencode dictionaries
 *
 * @typeParam Integer - The type of decoded integers. Defaults to `number`. Use `number | bigint`
 *   for values decoded with `largeIntegersAsBigInt: true`.
 */
export type BencodeDecodedValue<Integer = number> = Integer
	| Uint8Array
	| string
	| BencodeDecodedList<Integer>
	| BencodeDecodedDictionary<Integer>;

/**
 * An encodable list (array of encodable values).
 *
 * @typeParam Integer - The type of encodable integers, see {@link BencodeEncodableValue}.
 *
 * @see {@link BencodeEncodableValue} for possible element types
 */
export type BencodeEncodableList<Integer = number> = Array<BencodeEncodableValue<Integer>>;

/**
 * An encodable dictionary (object with string keys and encodable values).
 *
 * Keys will be automatically sorted lexicographically during encoding
 * to comply with the bencode specification.
 *
 * @typeParam Integer - The type of encodable integers, see {@link BencodeEncodableValue}.
 *
 * @see {@link BencodeEncodableValue} for possible value types
 */
export type BencodeEncodableDictionary<Integer = number> = { [key: string]: BencodeEncodableValue<Integer> };

/**
 * Union type representing all JavaScript values that can be encoded to bencode.
 *
 * **Supported types and their encoding:**
 * - `number` - Encoded as bencode integer. Floats are truncated toward zero.
 * - `bigint` - Encoded as bencode integer. Requires `Integer` to include `bigint`.
 * - `boolean` - Encoded as bencode integer (`true` → `i1e`, `false` → `i0e`)
 * - `string` - Encoded as bencode string (UTF-8 byte length prefix)
 * - `Uint8Array` - Encoded as bencode string (raw bytes)
 * - `ArrayBuffer` - Encoded as bencode string (raw bytes)
 * - `ArrayBufferView` - Encoded as bencode string (e.g., Uint8Array, DataView)
 * - `BencodeEncodableList` - Encoded as bencode list
 * - `BencodeEncodableDictionary` - Encoded as bencode dictionary
 * - `null` / `undefined` - Silently skipped in lists and dictionaries
 *
 * @typeParam Integer - The type of encodable integers. Defaults to `number`. Use
 *   `number | bigint` for data that can contain `bigint`.
 *
 * @example
 * ```typescript
 * // All of these are valid encodable values
 * encode(42);              // 'i42e'
 * encode(true);            // 'i1e'
 * encode('hello');         // '5:hello'
 * encode([1, 2, 3]);       // 'li1ei2ei3ee'
 * encode({ a: 1, b: 2 });  // 'd1:ai1e1:bi2ee'
 * ```
 */
export type BencodeEncodableValue<Integer = number> = Integer
	| boolean
	| string
	| Uint8Array
	| ArrayBuffer
	| ArrayBufferView
	| BencodeEncodableList<Integer>
	| BencodeEncodableDictionary<Integer>
	| null
	| undefined;

/**
 * Configuration options for {@link encodeToString} function.
 *
 * @example
 * ```typescript
 * const str = encodeToString({ foo: 'bar' }, { encoding: 'latin1' });
 * ```
 */
export interface IBencodeEncodeOptions {
	/**
	 * Character encoding for string output.
	 *
	 * @default 'utf8'
	 */
	encoding?: ByteEncoding;
}
