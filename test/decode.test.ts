import * as assert from 'assert';
import { decode, encodeToBytes, BencodeDecodeError, BencodeErrorCode } from '../src/index';
import { Bytes } from '../src/bytes';

describe('Bencode decoder tests', () => {
	test('should throw BencodeDecodeError with EMPTY_INPUT code if data to decode is not provided', () => {
		// @ts-ignore - for testing purposes
		expect(() => decode()).toThrow(BencodeDecodeError);
		// @ts-ignore - for testing purposes
		expect(() => decode(null)).toThrow(BencodeDecodeError);
		// @ts-ignore - for testing purposes
		expect(() => decode(undefined)).toThrow(BencodeDecodeError);

		try {
			// @ts-ignore - for testing purposes
			decode(undefined);
		}
		catch (error) {
			expect(error).toBeInstanceOf(BencodeDecodeError);
			expect((error as BencodeDecodeError).code).toBe(BencodeErrorCode.EMPTY_INPUT);
			expect((error as BencodeDecodeError).position).toBeUndefined();
		}
	});

	test('should throw BencodeDecodeError with INVALID_FORMAT code for invalid data', () => {
		expect(() => decode('asd')).toThrow(BencodeDecodeError);
		// @ts-ignore - for testing purposes
		expect(() => decode(42)).toThrow(BencodeDecodeError);
		// @ts-ignore - for testing purposes
		expect(() => decode([ 42 ])).toThrow(BencodeDecodeError);
		// @ts-ignore - for testing purposes
		expect(() => decode({ baz: 42 })).toThrow(BencodeDecodeError);
		// @ts-ignore - for testing purposes
		expect(() => decode(() => { })).toThrow(BencodeDecodeError);

		try {
			decode('asd');
		}
		catch (error) {
			expect(error).toBeInstanceOf(BencodeDecodeError);
			expect((error as BencodeDecodeError).code).toBe(BencodeErrorCode.INVALID_FORMAT);
			expect((error as BencodeDecodeError).position).toBe(0);
		}

		// Test with non-printable character (triggers hex formatting in error message)
		try {
			decode(new Uint8Array([ 0x01 ])); // SOH character (non-printable)
		}
		catch (error) {
			expect(error).toBeInstanceOf(BencodeDecodeError);
			expect((error as BencodeDecodeError).code).toBe(BencodeErrorCode.INVALID_FORMAT);
			expect((error as BencodeDecodeError).message).toContain('0x01');
		}
	});

	test('should throw BencodeDecodeError with UNEXPECTED_END code on unexpected end of data', () => {
		// List without end marker
		expect(() => decode('li42')).toThrow('Unexpected end of data');
		// Dictionary without end marker
		expect(() => decode('d3:foo')).toThrow('Unexpected end of data');
		// Integer without end marker
		expect(() => decode('i42')).toThrow('Unexpected end of data');
		// Integer with invalid terminator
		expect(() => decode('i42x')).toThrow('Unexpected end of data');
		// Nested list without end marker
		expect(() => decode('lli1e')).toThrow('Unexpected end of data');
		// Nested dictionary without end marker
		expect(() => decode('d1:ad1:bi1e')).toThrow('Unexpected end of data');
		// String length exceeds buffer
		expect(() => decode('100:abc')).toThrow('Unexpected end of data');

		try {
			decode('li42');
		}
		catch (error) {
			expect(error).toBeInstanceOf(BencodeDecodeError);
			expect((error as BencodeDecodeError).code).toBe(BencodeErrorCode.UNEXPECTED_END);
			expect((error as BencodeDecodeError).position).toBeDefined();
		}
	});

	describe('Uint8Array tests', () => {
		test('should decode Uint8Array string', () => {
			const result = decode(Bytes.fromString('0:'));
			assert.deepStrictEqual(result, new Uint8Array([]));
		});

		test('should decode Uint8Array number', () => {
			const result = decode(Bytes.fromString('i42e'));
			assert.deepStrictEqual(result, 42);
		});
	});

	describe('String tests', () => {
		test('should decode empty string', () => {
			const result = decode('0:');
			assert.deepStrictEqual(result, new Uint8Array([]));
		});

		test('should handle malformed string without delimiter', () => {
			// Malformed input without ':' - parser reads number then bytes from current position
			const result = decode('4spam');
			assert.deepStrictEqual(result, Bytes.fromString('spam'));
		});

		test('should decode string', () => {
			const result = decode('4:spam');
			assert.deepStrictEqual(result, Bytes.fromString('spam'));
		});

		test('should decode string with stringify option', () => {
			const result = decode('4:spam', { stringify: true });
			assert.deepStrictEqual(result, 'spam');
		});

		test('should decode string with custom encoding', () => {
			// Test latin1 encoding preserves high bytes
			const binaryData = new Uint8Array([ 0xB4, 0xFF, 0x80, 0x00 ]);
			const encoded = Bytes.concat([ Bytes.fromString('4:'), binaryData ]);
			const result = decode(encoded, { stringify: true, encoding: 'latin1' }) as string;
			const resultBytes = Bytes.fromString(result, 'latin1');
			assert.deepStrictEqual(resultBytes, binaryData);
		});

		test('should default to utf8 encoding when not specified', () => {
			const result = decode('4:spam', { stringify: true });
			assert.strictEqual(result, 'spam');
		});
	});

	describe('String length tests', () => {
		test.each([
			[ 'd-1:ai1ee', 1 ],
			[ 'd-1ai1ee', 1 ],
			[ 'd-1.5:ai1ee', 1 ],
			[ 'd1:ai1e-1:bi2ee', 7 ],
			[ 'ld-1:ai1eee', 2 ],
		])('should throw BencodeDecodeError with INVALID_FORMAT code for negative string length: %s', (data, position) => {
			const expected = expect.objectContaining({
				name: 'BencodeDecodeError',
				code: BencodeErrorCode.INVALID_FORMAT,
				message: expect.stringContaining('Invalid bencode: string length cannot be negative'),
				position,
			});
			expect(() => decode(data)).toThrow(expected);
			expect(() => decode(data, { strict: true })).toThrow(expected);
		});

		test('should report the position of the minus sign when a plus sign precedes it', () => {
			expect(() => decode('d+-1:ai1ee'))
				.toThrow(expect.objectContaining({ code: BencodeErrorCode.INVALID_FORMAT, position: 2 }));
		});

		test('should throw BencodeDecodeError for string length that overflows to infinity', () => {
			const digits = '9'.repeat(400);
			expect(() => decode(`d-${digits}:ai1ee`))
				.toThrow(expect.objectContaining({ code: BencodeErrorCode.INVALID_FORMAT, position: 1 }));
			expect(() => decode(`${digits}:a`))
				.toThrow(expect.objectContaining({ code: BencodeErrorCode.UNEXPECTED_END, position: 401 }));
		});

		test('should keep reporting NEGATIVE_ZERO for negative zero string length', () => {
			expect(() => decode('d-0:i1ee'))
				.toThrow(expect.objectContaining({ code: BencodeErrorCode.NEGATIVE_ZERO, position: 4 }));
		});

		test.each([ 'd-0.5:i1ee', 'di-0.5ei1ee' ])('should throw BencodeDecodeError with NEGATIVE_ZERO code for negative fraction as string length: %s', data => {
			expect(() => decode(data)).toThrow(expect.objectContaining({ code: BencodeErrorCode.NEGATIVE_ZERO }));
		});
	});

	describe('Integer tests', () => {
		test('should decode integer', () => {
			const result = decode('i42e');
			assert.strictEqual(result, 42);
		});

		test('should decode negative integer', () => {
			const result = decode('i-42e');
			assert.strictEqual(result, -42);
		});

		test('should decode integer with plus sign', () => {
			const result = decode('i+42e');
			assert.strictEqual(result, 42);
		});

		test('should decode zero', () => {
			const result = decode('i0e');
			assert.strictEqual(result, 0);
		});

		test('should throw BencodeDecodeError with NEGATIVE_ZERO code for negative zero', () => {
			expect(() => decode('i-0e')).toThrow('Invalid bencode: negative zero is not allowed');

			try {
				decode('i-0e');
			}
			catch (error) {
				expect(error).toBeInstanceOf(BencodeDecodeError);
				expect((error as BencodeDecodeError).code).toBe(BencodeErrorCode.NEGATIVE_ZERO);
			}
		});

		test('should throw BencodeDecodeError with LEADING_ZEROS code for leading zeros', () => {
			expect(() => decode('i03e')).toThrow('Invalid bencode: leading zeros are not allowed');
			expect(() => decode('i007e')).toThrow('Invalid bencode: leading zeros are not allowed');
			expect(() => decode('i-03e')).toThrow('Invalid bencode: leading zeros are not allowed');

			try {
				decode('i03e');
			}
			catch (error) {
				expect(error).toBeInstanceOf(BencodeDecodeError);
				expect((error as BencodeDecodeError).code).toBe(BencodeErrorCode.LEADING_ZEROS);
				expect((error as BencodeDecodeError).position).toBe(1);
			}
		});

		test('should decode float as int', () => {
			const result = decode('i42.2e');
			assert.strictEqual(result, 42);
		});

		test('should decode negative float as int', () => {
			const result = decode('i-42.2e');
			assert.strictEqual(result, -42);
		});

		test('should truncate float toward zero (not round)', () => {
			// 42.5 truncates to 42 (not 43)
			assert.strictEqual(decode('i42.5e'), 42);
			// 42.9 truncates to 42 (not 43)
			assert.strictEqual(decode('i42.9e'), 42);
			// -42.5 truncates to -42 (not -43)
			assert.strictEqual(decode('i-42.5e'), -42);
			// -42.9 truncates to -42 (not -43)
			assert.strictEqual(decode('i-42.9e'), -42);
		});

		test.each([ 'i-0.5e', 'i-.5e', 'i-0.05e', 'i-0.999e' ])('should truncate negative fraction to zero: %s', data => {
			assert.strictEqual(decode(data), 0);
			assert.strictEqual(decode(data, { strict: true }), 0);
			assert.deepStrictEqual(decode(`l${data}i7ee`), [ 0, 7 ]);
		});

		test.each([
			[ 'i9223372036854775807e', 9223372036854776000 ],
			[ 'i-9223372036854775808e', -9223372036854776000 ],
			[ 'i+9223372036854775807e', 9223372036854776000 ],
			[ 'i9223372036854775807.9e', 9223372036854776000 ],
			[ 'i-9223372036854775807.1.2e', -9223372036854776000 ],
			[ 'i9007199254740993e', 9007199254740992 ],
			[ 'i9007199254740995e', 9007199254740996 ],
			[ `i${'9'.repeat(310)}e`, Infinity ],
			[ `i-${'9'.repeat(310)}e`, -Infinity ],
		])('should decode integer beyond the safe range as the nearest number: %s', (data, expected) => {
			assert.strictEqual(decode(data), expected);
		});

		test.each([
			2 ** 53,
			2 ** 63,
			-(2 ** 64),
			1234567890123456800,
			1e21,
			1.2345678901234567e+100,
			Number.MAX_VALUE,
		])('should decode the number that was encoded: %s', value => {
			assert.strictEqual(decode(encodeToBytes(value)), value);
		});

		test('should decode integers at the limits of the safe range exactly', () => {
			assert.strictEqual(decode('i9007199254740991e'), Number.MAX_SAFE_INTEGER);
			assert.strictEqual(decode('i-9007199254740991e'), Number.MIN_SAFE_INTEGER);
		});

		test.each([ 'i-0.0e', 'i-0.e', 'i-.0e', 'i-.e' ])('should throw BencodeDecodeError with NEGATIVE_ZERO code for negative zero with decimal point: %s', data => {
			expect(() => decode(data)).toThrow(expect.objectContaining({ code: BencodeErrorCode.NEGATIVE_ZERO }));
		});
	});

	describe('Large integer tests', () => {
		const options = { largeIntegersAsBigInt: true };

		test.each([
			[ 'i9007199254740992e', 9007199254740992n ],
			[ 'i-9007199254740992e', -9007199254740992n ],
			[ 'i9007199254740993e', 9007199254740993n ],
			[ 'i-9223372036854775808e', -9223372036854775808n ],
			[ 'i18446744073709551615e', 18446744073709551615n ],
			[ 'i+9223372036854775807e', 9223372036854775807n ],
			[ 'i9223372036854775807.9e', 9223372036854775807n ],
			[ 'i-9223372036854775807.1.2e', -9223372036854775807n ],
			[ 'i+-9223372036854775807e', -9223372036854775807n ],
		])('should decode integer outside the safe range as bigint: %s', (data, expected) => {
			assert.strictEqual(decode(data, options), expected);
		});

		test.each([
			[ 'i0e', 0 ],
			[ 'i42e', 42 ],
			[ 'i-0.5e', 0 ],
			[ 'i9007199254740991e', Number.MAX_SAFE_INTEGER ],
			[ 'i-9007199254740991e', Number.MIN_SAFE_INTEGER ],
			[ 'i9007199254740991.9e', Number.MAX_SAFE_INTEGER ],
		])('should decode integer inside the safe range as number: %s', (data, expected) => {
			assert.strictEqual(decode(data, options), expected);
		});

		test('should decode nested large integers', () => {
			assert.deepStrictEqual(
				decode('d1:ali1ei9007199254740993ee1:bd1:ci-9007199254740993eee', { ...options, strict: true }),
				{ a: [ 1, 9007199254740993n ], b: { c: -9007199254740993n } },
			);
		});

		test('should return number when the option is false', () => {
			assert.strictEqual(decode('i9223372036854775807e', { largeIntegersAsBigInt: false }), 9223372036854776000);
		});

		test('should keep reporting malformed integers', () => {
			expect(() => decode('i9007199254740993', options))
				.toThrow(expect.objectContaining({ code: BencodeErrorCode.UNEXPECTED_END }));
			expect(() => decode('i+-9007199254740993e', { ...options, strict: true }))
				.toThrow(expect.objectContaining({ code: BencodeErrorCode.INVALID_FORMAT }));
			expect(() => decode('i-0e', options))
				.toThrow(expect.objectContaining({ code: BencodeErrorCode.NEGATIVE_ZERO }));
		});

		test.each([
			'9007199254740993:a',
			'di9007199254740993ei1ee',
		])('should report string length outside the safe range like without the option: %s', data => {
			const expected = expect.objectContaining({
				code: BencodeErrorCode.UNEXPECTED_END,
				message: expect.stringContaining('expected 9007199254740992 bytes for string'),
			});
			expect(() => decode(data)).toThrow(expected);
			expect(() => decode(data, options)).toThrow(expected);
		});

		test('should decode integer of 4300 digits', () => {
			const digits = '9'.repeat(4300);
			assert.strictEqual(decode(`i${digits}e`, options), (10n ** 4300n) - 1n);
			assert.strictEqual(decode(`i-${digits}.5e`, options), 1n - (10n ** 4300n));
		});

		test('should throw BencodeDecodeError with MAX_SIZE_EXCEEDED code for integer of more than 4300 digits', () => {
			const digits = '9'.repeat(4301);
			expect(() => decode(`li1ei-${digits}ee`, options)).toThrow(expect.objectContaining({
				name: 'BencodeDecodeError',
				code: BencodeErrorCode.MAX_SIZE_EXCEEDED,
				message: expect.stringContaining('Integer length 4301 exceeds maximum 4300 digits'),
				position: 6,
			}));
			assert.strictEqual(decode(`i${digits}e`), Infinity);
		});
	});

	describe('List tests', () => {
		test('should decode empty list', () => {
			const result = decode('le') as Array<unknown>;
			assert.deepStrictEqual(result, []);
		});

		test('should decode list of strings', () => {
			const result = decode('l4:spam3:bare') as Array<unknown>;
			assert.deepStrictEqual(result, [ Bytes.fromString('spam'), Bytes.fromString('bar') ]);
		});

		test('should decode list of integers', () => {
			const result = decode('li42ei-42ei42.2ei-42.2ei0ee') as Array<unknown>;
			assert.deepStrictEqual(result, [
				42, -42, 42, -42, 0,
			]);
		});

		test('should decode list with string and integer', () => {
			const result = decode('l4:spami42ee') as Array<unknown>;
			assert.deepStrictEqual(result, [ Bytes.fromString('spam'), 42 ]);
		});

		test('should decode list of lists with integers and strings', () => {
			const result = decode('ll4:spam3:bareli42ei-42ei42.2ei-42.2ei0eee') as Array<unknown>;

			assert.deepStrictEqual(result, [
				[ Bytes.fromString('spam'), Bytes.fromString('bar') ],
				[
					42, -42, 42, -42, 0,
				],
			]);
		});

		test('should decode list of dictionaries with integers and strings', () => {
			const result = decode('ld3:foo4:spam3:bari42eed3:baz4:test3:vazi-42eee') as Array<unknown>;

			assert.deepStrictEqual(result, [
				{ foo: Bytes.fromString('spam'), bar: 42 },
				{ baz: Bytes.fromString('test'), vaz: -42 },
			]);
		});
	});

	describe('Dictionary tests', () => {
		test('should decode empty dictionary', () => {
			const result = decode('de');
			assert.deepStrictEqual(result, { });
		});

		test('should decode dictionary with string', () => {
			const result = decode('d3:bar4:spame');
			assert.deepStrictEqual(result, { bar: Bytes.fromString('spam') });
		});

		test('should decode dictionary with integer', () => {
			const result = decode('d3:bari42ee');
			assert.deepStrictEqual(result, { bar: 42 });
		});

		test('should decode dictionary with string and integer', () => {
			const result = decode('d3:foo4:spam3:bari42ee');
			assert.deepStrictEqual(result, { foo: Bytes.fromString('spam'), bar: 42 });
		});

		test('should decode dictionary with list', () => {
			const result = decode('d3:barl4:spami42eee');
			assert.deepStrictEqual(result, { bar: [ Bytes.fromString('spam'), 42 ] });
		});

		test('should decode dictionary with dictionary', () => {
			const result = decode('d3:bard3:cow4:spamee');
			assert.deepStrictEqual(result, { bar: { cow: Bytes.fromString('spam') } });
		});
	});

	describe('Byte order mark tests', () => {
		test('should keep a leading byte order mark in a dictionary key', () => {
			assert.deepStrictEqual(decode('d6:\uFEFFfooi1ee'), { '\uFEFFfoo': 1 });
		});

		test.each([
			[ undefined, '\uFEFFfoo' ],
			[ 'utf8', '\uFEFFfoo' ],
			[ 'utf-8', '\uFEFFfoo' ],
			[ 'latin1', '\u00EF\u00BB\u00BFfoo' ],
			[ 'binary', '\u00EF\u00BB\u00BFfoo' ],
			[ 'ascii', '\u00EF\u00BB\u00BFfoo' ],
		] as const)('should keep a leading byte order mark in stringified text with encoding: %s', (encoding, text) => {
			const result = decode('d6:\uFEFFfoo6:\uFEFFfooe', { stringify: true, encoding });
			assert.deepStrictEqual(result, { [text]: text });
		});

		test('should re-encode a dictionary with byte order marks to the same bytes', () => {
			const data = Bytes.fromString('d3:foo3:bar6:\uFEFFfoo6:\uFEFFbare');
			assert.deepStrictEqual(encodeToBytes(decode<object>(data)), data);
			assert.deepStrictEqual(encodeToBytes(decode<object>(data, { stringify: true })), data);
		});

		test.each([
			[ 'strict', { strict: true }],
			[ 'strict and stringify', { strict: true, stringify: true }],
		])('should compare keys with their byte order mark with options: %s', (_, options) => {
			assert.deepStrictEqual(decode('d1:zi1e4:\uFEFFai2ee', options), { z: 1, '\uFEFFa': 2 });
			assert.deepStrictEqual(decode('d1:ai1e4:\uFEFFai2ee', options), { a: 1, '\uFEFFa': 2 });
			expect(() => decode('d4:\uFEFFai1e1:zi2ee', options))
				.toThrow(expect.objectContaining({ code: BencodeErrorCode.UNSORTED_KEYS, position: 13 }));
			expect(() => decode('d4:\uFEFFai1e4:\uFEFFai2ee', options))
				.toThrow(expect.objectContaining({ code: BencodeErrorCode.UNSORTED_KEYS, position: 16 }));
		});
	});

	describe('Strict mode tests', () => {
		test('should accept correctly sorted dictionary keys in strict mode', () => {
			// Keys 'a', 'b', 'c' are in sorted order
			const result = decode('d1:ai1e1:bi2e1:ci3ee', { strict: true });
			assert.deepStrictEqual(result, { a: 1, b: 2, c: 3 });
		});

		test('should throw BencodeDecodeError with UNSORTED_KEYS code for unsorted dictionary keys in strict mode', () => {
			// Keys 'b', 'a' are not in sorted order
			expect(() => decode('d1:bi1e1:ai2ee', { strict: true }))
				.toThrow('Invalid bencode: dictionary keys must be in sorted order');

			try {
				decode('d1:bi1e1:ai2ee', { strict: true });
			}
			catch (error) {
				expect(error).toBeInstanceOf(BencodeDecodeError);
				expect((error as BencodeDecodeError).code).toBe(BencodeErrorCode.UNSORTED_KEYS);
			}
		});

		test('should throw BencodeDecodeError with UNSORTED_KEYS code for duplicate dictionary keys in strict mode', () => {
			// Duplicate key 'a'
			expect(() => decode('d1:ai1e1:ai2ee', { strict: true }))
				.toThrow('Invalid bencode: dictionary keys must be in sorted order');

			try {
				decode('d1:ai1e1:ai2ee', { strict: true });
			}
			catch (error) {
				expect(error).toBeInstanceOf(BencodeDecodeError);
				expect((error as BencodeDecodeError).code).toBe(BencodeErrorCode.UNSORTED_KEYS);
			}
		});

		test('should accept unsorted dictionary keys without strict mode', () => {
			// Keys 'b', 'a' are not in sorted order, but strict mode is off
			const result = decode('d1:bi1e1:ai2ee');
			assert.deepStrictEqual(result, { b: 1, a: 2 });
		});

		test('should validate nested dictionary key order in strict mode', () => {
			// Outer keys sorted, inner keys unsorted
			expect(() => decode('d1:ad1:bi1e1:ai2eee', { strict: true }))
				.toThrow('Invalid bencode: dictionary keys must be in sorted order');
		});

		test('should validate key order with stringify option in strict mode', () => {
			// Keys 'b', 'a' are not in sorted order, with stringify enabled
			expect(() => decode('d1:bi1e1:ai2ee', { strict: true, stringify: true }))
				.toThrow('Invalid bencode: dictionary keys must be in sorted order');
		});

		test('should throw BencodeDecodeError with TRAILING_DATA code for trailing data after integer in strict mode', () => {
			expect(() => decode('i42ei99e', { strict: true }))
				.toThrow('Invalid bencode: unexpected data after valid bencode');

			try {
				decode('i42ei99e', { strict: true });
			}
			catch (error) {
				expect(error).toBeInstanceOf(BencodeDecodeError);
				expect((error as BencodeDecodeError).code).toBe(BencodeErrorCode.TRAILING_DATA);
				// position is undefined for trailing data errors
				expect((error as BencodeDecodeError).position).toBeUndefined();
			}
		});

		test('should throw BencodeDecodeError with TRAILING_DATA code for trailing data after string in strict mode', () => {
			expect(() => decode('4:spamextra', { strict: true }))
				.toThrow('Invalid bencode: unexpected data after valid bencode');

			try {
				decode('4:spamextra', { strict: true });
			}
			catch (error) {
				expect(error).toBeInstanceOf(BencodeDecodeError);
				expect((error as BencodeDecodeError).code).toBe(BencodeErrorCode.TRAILING_DATA);
			}
		});

		test('should throw BencodeDecodeError with TRAILING_DATA code for trailing data after list in strict mode', () => {
			expect(() => decode('li1eei2e', { strict: true }))
				.toThrow('Invalid bencode: unexpected data after valid bencode');

			try {
				decode('li1eei2e', { strict: true });
			}
			catch (error) {
				expect(error).toBeInstanceOf(BencodeDecodeError);
				expect((error as BencodeDecodeError).code).toBe(BencodeErrorCode.TRAILING_DATA);
			}
		});

		test('should throw BencodeDecodeError with TRAILING_DATA code for trailing data after dictionary in strict mode', () => {
			expect(() => decode('d1:ai1eei2e', { strict: true }))
				.toThrow('Invalid bencode: unexpected data after valid bencode');

			try {
				decode('d1:ai1eei2e', { strict: true });
			}
			catch (error) {
				expect(error).toBeInstanceOf(BencodeDecodeError);
				expect((error as BencodeDecodeError).code).toBe(BencodeErrorCode.TRAILING_DATA);
			}
		});

		test.each([
			[ 'ie', 1 ],
			[ 'i+e', 2 ],
			[ 'i.e', 1 ],
			[ 'li1eiee', 5 ],
			[ 'd1:aiee', 5 ],
			[ 'd:i1ee', 1 ],
			[ 'dlee', 1 ],
		])('should throw BencodeDecodeError with INVALID_FORMAT code for number without digits in strict mode: %s', (data, position) => {
			expect(() => decode(data, { strict: true })).toThrow(expect.objectContaining({
				name: 'BencodeDecodeError',
				code: BencodeErrorCode.INVALID_FORMAT,
				message: expect.stringContaining('Invalid bencode: expected a digit'),
				position,
			}));
		});

		test('should decode integer without digits as zero without strict mode', () => {
			assert.strictEqual(decode('ie'), 0);
			assert.strictEqual(decode('i+e'), 0);
			assert.deepStrictEqual(decode('d13:creation dateiee'), { 'creation date': 0 });
		});

		test.each([
			[ 'i+-1e', 2 ],
			[ 'd1:ai+-5ee', 6 ],
		])('should throw BencodeDecodeError with INVALID_FORMAT code for multiple signs in strict mode: %s', (data, position) => {
			expect(() => decode(data, { strict: true })).toThrow(expect.objectContaining({
				name: 'BencodeDecodeError',
				code: BencodeErrorCode.INVALID_FORMAT,
				message: expect.stringContaining('Invalid bencode: multiple signs are not allowed'),
				position,
			}));
		});

		test('should decode integer with plus and minus signs without strict mode', () => {
			assert.strictEqual(decode('i+-1e'), -1);
		});

		test('should keep documented plus sign and float extensions in strict mode', () => {
			assert.strictEqual(decode('i+42e', { strict: true }), 42);
			assert.strictEqual(decode('i-42.9e', { strict: true }), -42);
			assert.strictEqual(decode('i.5e', { strict: true }), 0);
		});

		test.each([
			[ 'i', BencodeErrorCode.UNEXPECTED_END, 1 ],
			[ 'i+-', BencodeErrorCode.UNEXPECTED_END, 3 ],
			[ 'ix', BencodeErrorCode.UNEXPECTED_END, 1 ],
			[ 'i--1e', BencodeErrorCode.UNEXPECTED_END, 2 ],
			[ 'i-e', BencodeErrorCode.NEGATIVE_ZERO, 3 ],
			[ 'i+-0e', BencodeErrorCode.NEGATIVE_ZERO, 5 ],
			[ 'i+-03e', BencodeErrorCode.LEADING_ZEROS, 3 ],
		])('should report the same error with and without strict mode for malformed integer: %s', (data, code, position) => {
			const expected = expect.objectContaining({ code, position });
			expect(() => decode(data)).toThrow(expected);
			expect(() => decode(data, { strict: true })).toThrow(expected);
		});

		test('should ignore trailing data without strict mode', () => {
			const result = decode('i42ei99e');
			assert.strictEqual(result, 42);
		});
	});

	describe('Security limit tests', () => {
		test('should throw BencodeDecodeError with MAX_SIZE_EXCEEDED code when string exceeds maxStringLength', () => {
			expect(() => decode('10:helloworld', { maxStringLength: 5 }))
				.toThrow('String length 10 exceeds maximum 5');

			try {
				decode('10:helloworld', { maxStringLength: 5 });
			}
			catch (error) {
				expect(error).toBeInstanceOf(BencodeDecodeError);
				expect((error as BencodeDecodeError).code).toBe(BencodeErrorCode.MAX_SIZE_EXCEEDED);
				expect((error as BencodeDecodeError).position).toBeDefined();
			}
		});

		test('should allow string within maxStringLength limit', () => {
			const result = decode('5:hello', { maxStringLength: 10 });
			assert.deepStrictEqual(result, Bytes.fromString('hello'));
		});

		test('should throw BencodeDecodeError with MAX_DEPTH_EXCEEDED code when list nesting exceeds maxDepth', () => {
			// Nested list: llli1eeee (depth 3)
			expect(() => decode('llli1eeee', { maxDepth: 2 }))
				.toThrow('Nesting depth 3 exceeds maximum 2');

			try {
				decode('llli1eeee', { maxDepth: 2 });
			}
			catch (error) {
				expect(error).toBeInstanceOf(BencodeDecodeError);
				expect((error as BencodeDecodeError).code).toBe(BencodeErrorCode.MAX_DEPTH_EXCEEDED);
				expect((error as BencodeDecodeError).position).toBeDefined();
			}
		});

		test('should throw BencodeDecodeError with MAX_DEPTH_EXCEEDED code when dictionary nesting exceeds maxDepth', () => {
			// Nested dictionary: d1:ad1:bd1:ci1eeee (depth 3)
			expect(() => decode('d1:ad1:bd1:ci1eeee', { maxDepth: 2 }))
				.toThrow('Nesting depth 3 exceeds maximum 2');

			try {
				decode('d1:ad1:bd1:ci1eeee', { maxDepth: 2 });
			}
			catch (error) {
				expect(error).toBeInstanceOf(BencodeDecodeError);
				expect((error as BencodeDecodeError).code).toBe(BencodeErrorCode.MAX_DEPTH_EXCEEDED);
				expect((error as BencodeDecodeError).position).toBeDefined();
			}
		});

		test('should allow nesting within maxDepth limit', () => {
			// List depth 2
			const listResult = decode('lli1eee', { maxDepth: 2 });
			assert.deepStrictEqual(listResult, [[ 1 ]]);

			// Dictionary depth 2
			const dictResult = decode('d1:ad1:bi1eee', { maxDepth: 2 });
			assert.deepStrictEqual(dictResult, { a: { b: 1 } });
		});

		test('should count mixed list and dictionary nesting for maxDepth', () => {
			// d1:ali1eee - dict containing list (depth 2)
			const result = decode('d1:ali1eee', { maxDepth: 2 });
			assert.deepStrictEqual(result, { a: [ 1 ] });

			// d1:alli1eeee - dict containing list containing list (depth 3)
			expect(() => decode('d1:alli1eeee', { maxDepth: 2 }))
				.toThrow('Nesting depth 3 exceeds maximum 2');
		});
	});

	describe('BencodeDecoder.getCurrentPosition() tests', () => {
		test('should expose getCurrentPosition method through decoder', async () => {
			// Import BencodeDecoder directly to test getCurrentPosition
			const { BencodeDecoder } = await import('../src/BencodeDecoder');
			const decoder = new BencodeDecoder('i42e');
			assert.strictEqual(decoder.getCurrentPosition(), 0);
			decoder.decode();
			assert.strictEqual(decoder.getCurrentPosition(), 4);
		});
	});
});
