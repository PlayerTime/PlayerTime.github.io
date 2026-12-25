//=====================================================================
//
//   Mega CD BackupRAM management tool
//
// Copyright (c) 2022 Ian Karlsson
//
// Permission is hereby granted, free of charge, to any person obtaining a copy
// of this software and associated documentation files (the "Software"), to deal
// in the Software without restriction, including without limitation the rights
// to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
// copies of the Software, and to permit persons to whom the Software is
// furnished to do so, subject to the following conditions:
//
// The above copyright notice and this permission notice shall be included in all
// copies or substantial portions of the Software.
//
// THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
// IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
// FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
// AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
// LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
// OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
// SOFTWARE.
//=====================================================================

// ---------------------------------------------------------------------
// Modified in 2026 for the Player Time Mega CD BIOS:
//  - library part only, freestanding (no stdio/stdlib)
//  - the backup RAM is accessed directly on the Mega CD sub CPU bus
//    (one byte out of two, odd addresses from BRAM_BASE)
// ---------------------------------------------------------------------
#include <stdint.h>
#include <stddef.h>
void *memcpy(void *d, const void *s, size_t n);
int memcmp(const void *a, const void *b, size_t n);
#ifndef BRAM_BASE
#define BRAM_BASE 0xFE0001UL
#endif
#define BRD(a) (*(volatile uint8_t *)(BRAM_BASE + ((uint32_t)(a) << 1)))
#define BWR(a, v) (*(volatile uint8_t *)(BRAM_BASE + ((uint32_t)(a) << 1)) = (uint8_t)(v))
static void bram_to_mem(uint8_t *d, uint32_t a, uint32_t n) { while(n--) *d++ = BRD(a++); }
static void mem_to_bram(uint32_t a, const uint8_t *s, uint32_t n) { while(n--) { BWR(a, *s++); a++; } }
static void bram_move(uint32_t d, uint32_t s, uint32_t n) { while(n--) { BWR(d, BRD(s)); d++; s++; } }

static const uint8_t rs8_index_of[256] = {0,1,2,26,3,51,27,199,4,224,52,239,28,105,200,76,5,101,225,15,53,142,240,130,29,194,106,249,201,9,77,114,6,139,102,48,226,37,16,34,54,148,143,219,241,19,131,70,30,182,195,126,107,40,250,186,202,155,10,121,78,229,115,167,7,192,140,99,103,222,49,254,227,153,38,180,17,146,35,137,55,209,149,207,144,151,220,190,242,211,20,93,132,57,71,65,31,67,183,164,196,73,127,111,108,59,41,85,251,134,187,62,203,95,156,160,11,22,122,44,79,213,230,173,116,244,168,88,8,113,193,248,141,129,100,14,104,75,223,238,50,198,255,25,228,166,154,120,39,185,181,125,18,69,147,218,36,33,138,47,56,64,210,92,150,189,208,206,145,136,152,179,221,253,191,98,243,87,212,172,21,43,94,159,133,61,58,84,72,110,66,163,32,46,68,217,184,124,165,119,197,24,74,237,128,13,112,247,109,162,60,83,42,158,86,171,252,97,135,178,188,205,63,91,204,90,96,177,157,170,161,82,12,246,23,236,123,118,45,216,80,175,214,234,231,232,174,233,117,215,245,235,169,81,89,176};
static const uint8_t rs8_alpha_to[256] = {0,1,2,4,8,16,32,64,128,29,58,116,232,205,135,19,38,76,152,45,90,180,117,234,201,143,3,6,12,24,48,96,192,157,39,78,156,37,74,148,53,106,212,181,119,238,193,159,35,70,140,5,10,20,40,80,160,93,186,105,210,185,111,222,161,95,190,97,194,153,47,94,188,101,202,137,15,30,60,120,240,253,231,211,187,107,214,177,127,254,225,223,163,91,182,113,226,217,175,67,134,17,34,68,136,13,26,52,104,208,189,103,206,129,31,62,124,248,237,199,147,59,118,236,197,151,51,102,204,133,23,46,92,184,109,218,169,79,158,33,66,132,21,42,84,168,77,154,41,82,164,85,170,73,146,57,114,228,213,183,115,230,209,191,99,198,145,63,126,252,229,215,179,123,246,241,255,227,219,171,75,150,49,98,196,149,55,110,220,165,87,174,65,130,25,50,100,200,141,7,14,28,56,112,224,221,167,83,166,81,162,89,178,121,242,249,239,195,155,43,86,172,69,138,9,18,36,72,144,61,122,244,245,247,243,251,235,203,139,11,22,44,88,176,125,250,233,207,131,27,54,108,216,173,71,142};
static const uint8_t rs6_index_of[256] = {0,1,2,7,3,13,8,27,4,33,14,36,9,49,28,19,5,25,34,17,15,53,37,55,10,46,50,39,29,42,20,57,6,63,26,12,35,32,18,48,16,24,54,52,38,45,56,41,11,62,47,31,51,23,40,44,30,61,43,22,21,60,58,59,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0};
static const uint8_t rs6_alpha_to[256] = {0,1,2,4,8,16,32,3,6,12,24,48,35,5,10,20,40,19,38,15,30,60,59,53,41,17,34,7,14,28,56,51,37,9,18,36,11,22,44,27,54,47,29,58,55,45,25,50,39,13,26,52,43,21,42,23,46,31,62,63,61,57,49,33,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0};
static const uint16_t crc_table[256] = {0,4129,8258,12387,16516,20645,24774,28903,33032,37161,41290,45419,49548,53677,57806,61935,4657,528,12915,8786,21173,17044,29431,25302,37689,33560,45947,41818,54205,50076,62463,58334,9314,13379,1056,5121,25830,29895,17572,21637,42346,46411,34088,38153,58862,62927,50604,54669,13907,9842,5649,1584,30423,26358,22165,18100,46939,42874,38681,34616,63455,59390,55197,51132,18628,22757,26758,30887,2112,6241,10242,14371,51660,55789,59790,63919,35144,39273,43274,47403,23285,19156,31415,27286,6769,2640,14899,10770,56317,52188,64447,60318,39801,35672,47931,43802,27814,31879,19684,23749,11298,15363,3168,7233,60846,64911,52716,56781,44330,48395,36200,40265,32407,28342,24277,20212,15891,11826,7761,3696,65439,61374,57309,53244,48923,44858,40793,36728,37256,33193,45514,41451,53516,49453,61774,57711,4224,161,12482,8419,20484,16421,28742,24679,33721,37784,41979,46042,49981,54044,58239,62302,689,4752,8947,13010,16949,21012,25207,29270,46570,42443,38312,34185,62830,58703,54572,50445,13538,9411,5280,1153,29798,25671,21540,17413,42971,47098,34713,38840,59231,63358,50973,55100,9939,14066,1681,5808,26199,30326,17941,22068,55628,51565,63758,59695,39368,35305,47498,43435,22596,18533,30726,26663,6336,2273,14466,10403,52093,56156,60223,64286,35833,39896,43963,48026,19061,23124,27191,31254,2801,6864,10931,14994,64814,60687,56684,52557,48554,44427,40424,36297,31782,27655,23652,19525,15522,11395,7392,3265,61215,65342,53085,57212,44955,49082,36825,40952,28183,32310,20053,24180,11923,16050,3793,7920};

struct buram_rs
{
	uint8_t mm; // Bits per symbol
	uint8_t nn; // Symbols per block
	const uint8_t *index_of; // Antilog lookup (precomputed, read-only)
	const uint8_t *alpha_to; // Log lookup (precomputed, read-only)
	const uint8_t *polygen; // Generator polynomial lookup
};

struct buram
{
	struct buram_rs rs8;
	struct buram_rs rs6;

	const uint16_t *crc_tab; // precomputed, read-only

	uint8_t *data;
	uint32_t size;
	uint32_t top_of_dir;

	uint8_t rs_buffer[36]; // Last decoded block
	uint32_t rs_buffer_addr;
	uint16_t rs_status;
};

struct buram_stat
{
	uint8_t format[12];
	uint8_t volume[12];
	uint16_t num_free_blocks;
	uint16_t num_files;
};

struct buram_file
{
	uint8_t filename[11];
	uint8_t use_ecc;
	uint16_t start_block;
	uint16_t size;
};

//=====================================================================
// Initialize Reed-Solomon context
//---------------------------------------------------------------------
static void buram_rs_init(struct buram_rs *rs, uint8_t poly, uint8_t symsize, const uint8_t* polygen)
{
	rs->polygen = polygen;

	rs->mm = symsize;
	rs->nn = (1 << symsize) - 1;

	// Galois field tables: generated at build time (same algorithm)
	rs->index_of = (symsize == 8) ? rs8_index_of : rs6_index_of;
	rs->alpha_to = (symsize == 8) ? rs8_alpha_to : rs6_alpha_to;
}

//=====================================================================
// Add with modulo
//---------------------------------------------------------------------
static uint8_t buram_rs_add_mod(struct buram_rs *rs, int i, uint16_t d)
{
	d += rs->polygen[i];
	while(d >= rs->nn)
		d -= rs->nn;
	return rs->alpha_to[d + 1];
}

//=====================================================================
// Encode Reed-Solomon block
//---------------------------------------------------------------------
static void buram_rs_encode(struct buram_rs *rs, uint8_t *data)
{
	uint8_t *p1 = data + 6;
	uint8_t *p2 = data + 7;
	*p1 = 0;
	*p2 = 0;

	for(int i = 0; i < 6; i++)
	{
		uint8_t d = data[i];
		if(d)
		{
			d = rs->index_of[d] - 1;
			*p1 ^= buram_rs_add_mod(rs, i, d);
			*p2 ^= buram_rs_add_mod(rs, i+6, d);
		}
	}
}

//=====================================================================
// Decode Reed-Solomon block and perform error correction
//---------------------------------------------------------------------
static uint8_t buram_rs_decode(struct buram_rs *rs, uint8_t *data)
{
	uint8_t error_mask = 0;
	uint8_t error_loc = 0;

	// calculate error location (syndrome)
	for(int i = 0; i < 8; i++)
	{
		uint16_t d = data[i];
		error_mask ^= d;
		if(d)
		{
			d = rs->index_of[d] + 6 - i;
			while(d >= rs->nn)
				d -= rs->nn;
			error_loc ^= rs->alpha_to[d + 1];
		}
	}

	// correct a single error
	if(error_mask)
	{
		uint16_t d = rs->nn + rs->index_of[error_loc] - rs->index_of[error_mask];
		while(d >= rs->nn)
			d -= rs->nn;
		if(d < 8)
		{
			data[7 - d] ^= error_mask;
			return 1<<1; // error found and corrected
		}
		return 1<<2; // error found but not corrected
	}
	return 0; // no error found
}


//=====================================================================
// Generate the CRC table using polynomial for CRC-16 CCITT.
//---------------------------------------------------------------------
static void buram_crc_init(struct buram *brm)
{
	brm->crc_tab = crc_table; // generated at build time (CRC-16 CCITT)
}

//=====================================================================
// Calculate CCITT checksum over 32 bytes
//---------------------------------------------------------------------
static uint16_t buram_crc(struct buram *brm, uint8_t* msg)
{
	uint16_t d = 0;
	for(int i = 0; i < 32; i++)
		d = (d << 8) ^ brm->crc_tab[msg[i] ^ (d >> 8)];
	return d;
}

//=====================================================================
// Interleave 36 bytes of data into 48 bytes
//---------------------------------------------------------------------
static void buram_interleave_data(uint8_t* in, uint8_t* out)
{
	uint16_t sr;
	for(int i = 0; i < 12; i++)
	{
		uint16_t sr = *in++;		// ---- ---- aaaa aaaa
		*out++ = sr;				//           **** **--
		sr <<= 8;
		sr |= *in++;				// aaaa aaaa bbbb bbbb
		*out++ = sr >> 2;			//        ** **** --
		sr <<= 8;
		sr |= *in++;				// bbbb bbbb aaaa aaaa
		*out++ = sr >> 4;			//      **** **--
		*out++ = sr << 2;			//             ** ****
	}
}

//=====================================================================
// Deinterleave 36 bytes of data from 48 bytes
//---------------------------------------------------------------------
static void buram_deinterleave_data(uint8_t* in, uint8_t* out)
{
	uint16_t sr;
	for(int i = 0; i < 12; i++)
	{
		uint16_t sr = *in++;    	// ---- ---- AAAA AAaa
		sr <<= 6;               	// --AA AAAA aa-- ----
		sr = (sr & 0xff00) | *in++;	// --AA AAAA BBBB BBbb
		*out++ = sr >> 6;			//   ** **** **
		sr <<= 6;					// AABB BBBB bb-- ----
		sr = (sr & 0xff00) | *in++;	// AABB BBBB CCCC CCcc
		*out++ = sr >> 4;			//      **** ****
		sr <<= 6;					// BBCC CCCC
		sr = (sr & 0xff00) | *in++;	// BBCC CCCC DDDD DDdd
		*out++ = sr >> 2;			//        ** **** **
	}
}

//=====================================================================
// Interleave the 6-bit RS code
//---------------------------------------------------------------------
// The 6-bit code consists of the most significant 6 bits of each byte in
// the message.  ECC is done on a per-subblock level.
// The order of the bytes in the complete 64-byte block is as follows.
// A* is the first subblock, B* is the second subblock and so on.
// The number indicates the order of the byte within that block.
//
// This diagram shows the assignments of blocks and bytes in the packet.
//       00 01 02 03 04 05 06 07 - BYTE number
//      ------------------------
// 	00 | A0 B0 C0 D0 E0 F0 G0 H0 --- Data bits
// 	08 | D5 A1 B1 C1 D1 E1 F1 G1
// 	10 | H1 E5 A2 B2 C2 D2 E2 F2
// 	18 | G2 H2 F5 A3 B3 C3 D3 E3
// 	20 | F3 G3 H3 G5 A4 B4 C4 D4
// 	28 | E4 F4 G4 H4 H5 A5 B5 C5
//  ---+------------------------
// 	30 | A6 B6 C6 D6 E6 F6 G6 H6 --- Parity bits
// 	38 | A7 B7 C7 D7 E7 F7 G7 H7
static void buram_interleave_rs6(int block, uint8_t *in, uint8_t *out)
{
	static const uint8_t last_data_byte[8] = {0x2d,0x2e,0x2f,0x08,0x11,0x1a,0x23,0x2c};
	for(int i=0; i<5; i++)
		out[block + i*9] = in[i] << 2;
	out[last_data_byte[block]] = in[5] << 2;
	out[0x30 + block] = in[6] << 2;
	out[0x38 + block] = in[7] << 2;
}

//=====================================================================
// Deinterleave the 6-bit RS code so that parity bits are at the bottom
//---------------------------------------------------------------------
static void buram_deinterleave_rs6(int block, uint8_t *in, uint8_t *out)
{
	static const uint8_t last_data_byte[8] = {0x2d,0x2e,0x2f,0x08,0x11,0x1a,0x23,0x2c};
	for(int i=0; i<5; i++)
		out[i] = in[block + i*9] >> 2;
	out[5] = in[last_data_byte[block]] >> 2;
	out[6] = in[0x30 + block] >> 2;
	out[7] = in[0x38 + block] >> 2;
}

//=====================================================================
// Interleave the 8-bit RS code
//---------------------------------------------------------------------
// ECC is done on a per-subblock level. Each block consists of 8 subblocks.
//
// The first byte of the subblock consists of bit 7 of the corresponding
// bytes in the packet. The second byte consists of bit 6, and so on.
// This is done so that bytes 6 and 7 of the subblock (corresponding to
// bits 6 and 7 in the packet) will contain the parity bits.
//
// This diagram shows the assignment of bits within one packet
//       07 06 05 04 03 02 | 01 00 - BIT number
//      -------------------+------
// 	38 | A0 A1 A2 A3 A4 A5 | A6 A7 --- Parity bits
// 	30 | B0 B1 B2 B3 B4 B5 | B6 B7
// 	28 | C0 C1 C2 C3 C4 C5 | C6 C7
// 	20 | D0 D1 D2 D3 D4 D5 | D6 D7
// 	18 | E0 E1 E2 E3 E4 E5 | E6 E7
// 	10 | F0 F1 F2 F3 F4 F5 | F6 F7
// 	08 | G0 G1 G2 G3 G4 G5 | G6 G7
// 	00 | H0 H1 H2 H3 H4 H5 | H6 H7
//              |
//               - Data bits
static void buram_interleave_rs8(int block, uint8_t *in, uint8_t *out)
{
	for(int i=0; i<8; i++)
	{
		uint8_t tmp = in[i];
		for(int j=0; j<8; j++)
		{
			out[block + j*8] = (out[block + j*8] << 1) | (tmp >> 7);
			tmp <<= 1;
		}
	}
}

//=====================================================================
// Deinterleave the 8-bit RS code so that parity bits are at the bottom
//---------------------------------------------------------------------
static void buram_deinterleave_rs8(int block, uint8_t *in, uint8_t *out)
{
	for(int i=0; i<8; i++)
	{
		uint8_t tmp = in[block + i*8];
		for(int j=0; j<8; j++)
		{
			out[j] = (out[j] << 1) | (tmp >> 7);
			tmp <<= 1;
		}
	}
}

//=====================================================================
// Encode an ecc block
//---------------------------------------------------------------------
static void buram_encode(struct buram *brm, uint8_t *buf, uint8_t *out)
{
	uint8_t block_buf[8];

	// Calculate CRC
	uint16_t crc = buram_crc(brm, buf + 2);
	buf[0] = crc >> 8;
	buf[1] = crc;
	buf[34] = ~buf[0];
	buf[35] = ~buf[1];

	// Interleave data
	buram_interleave_data(buf, out);
	// Encode with the 6-bit RS code
	for(int block = 0; block < 8; block++)
	{
		buram_deinterleave_rs6(block, out, block_buf);
		buram_rs_encode(&brm->rs6, block_buf);
		buram_interleave_rs6(block, block_buf, out);
	}
	// Encode with the 8-bit RS code
	for(int block = 0; block < 8; block++)
	{
		buram_deinterleave_rs8(block, out, block_buf);
		buram_rs_encode(&brm->rs8, block_buf);
		buram_interleave_rs8(block, block_buf, out);
	}
}

//=====================================================================
// Decode an ecc block
//---------------------------------------------------------------------
static int buram_decode(struct buram *brm, uint8_t *in, uint8_t *buf)
{
	uint8_t block_buf[8];
	uint16_t flags = 0;

	// Decode the 8-bit RS code
	for(int block = 0; block < 8; block++)
	{
		buram_deinterleave_rs8(block, in, block_buf);
		flags |= buram_rs_decode(&brm->rs8, block_buf);
		buram_interleave_rs8(block, block_buf, in);
	}
	// Decode the 6-bit RS code
	for(int block = 0; block < 8; block++)
	{
		buram_deinterleave_rs6(block, in, block_buf);
		flags |= buram_rs_decode(&brm->rs6, block_buf);
		buram_interleave_rs6(block, block_buf, in);
	}
	// Deinterleave data
	buram_deinterleave_data(in, buf);
	// Calculate CRC
	uint16_t crc = buram_crc(brm, buf + 2);
	uint16_t check_crc1 = (buf[0] << 8) | buf[1];
	uint16_t check_crc2 = ~((buf[34] << 8) | buf[35]);

	if(crc != check_crc1 && crc != check_crc2)
		flags |= 8;
	return flags;
}

//=====================================================================
// Get data from SRAM
//---------------------------------------------------------------------
static int buram_get_data(struct buram *brm, uint32_t address, uint32_t size, uint8_t *buffer)
{
	if(brm->size && brm->data)
		while(size--)
			*buffer++ = BRD((address++) & (brm->size - 1));
	return size;
}

//=====================================================================
// Get data from SRAM
//---------------------------------------------------------------------
static int buram_set_data(struct buram *brm, uint32_t address, uint32_t size, uint8_t *buffer)
{
	if(brm->size && brm->data)
		while(size--)
			BWR((address++) & (brm->size - 1), *buffer++);
	return size;
}

//=====================================================================
// Decode to the temp buffer
//---------------------------------------------------------------------
static uint8_t* buram_decode_buffer(struct buram *brm, uint32_t address)
{
	uint32_t buffer_address = address & -0x40;
	if(brm->rs_buffer_addr != buffer_address)
	{
		uint8_t sram_buf[64];
		buram_get_data(brm, buffer_address, 64, sram_buf);
		brm->rs_status = buram_decode(brm, sram_buf, brm->rs_buffer);
		brm->rs_buffer_addr = buffer_address;
	}
	return brm->rs_buffer + 2 + ((address ^ buffer_address) >> 1);
}

//=====================================================================
// Encode the temp buffer
//---------------------------------------------------------------------
static void buram_encode_buffer(struct buram *brm, uint32_t address, uint8_t *data, uint32_t size)
{
	uint8_t sram_buf[64];
	uint32_t buffer_address = address & -0x40;
	if(size < 32 && brm->rs_buffer_addr != buffer_address)
	{
		buram_get_data(brm, buffer_address, 64, sram_buf);
		brm->rs_status = buram_decode(brm, sram_buf, brm->rs_buffer);
	}
	brm->rs_buffer_addr = buffer_address;
	uint8_t *write_ptr = brm->rs_buffer + 2 + ((address ^ buffer_address) >> 1);
	while(size--)
		*write_ptr++ = *data++;

	buram_encode(brm, brm->rs_buffer, sram_buf);
	buram_set_data(brm, buffer_address, 64, sram_buf);
}

//=====================================================================
// Find a number that occurs at least 3 times
//---------------------------------------------------------------------
static int16_t buram_read_repeat_code(uint32_t data, int count)
{
	{
		uint16_t buf[4];
		for(int i = 0; i < count; i++)
		{
			buf[i] = (BRD(data) << 8) | BRD(data + 1);
			data += 2;
		}
		for(int i = 0; i < (count/2); i++)
		{
			int repeats = 0;
			for(int j=i+1; j<count; j++)
			{
				if(buf[i] == buf[j])
					repeats++;
			}
			if(repeats > (count/2))
				return buf[i];
		}
	}
	return -1;
}

//=====================================================================
// Write repeating code
//---------------------------------------------------------------------
static void buram_write_repeat_code(uint32_t data, int count, uint16_t val)
{
	while(count--)
	{
		BWR(data++, val >> 8);
		BWR(data++, val);
	}
}

//=====================================================================
// Get the number of free blocks
//---------------------------------------------------------------------
static int16_t buram_get_free_blocks(struct buram *brm)
{
	if(brm->size >= 64)
		return buram_read_repeat_code(brm->top_of_dir + 0x10, 4);
	else
		return -1;
}

//=====================================================================
// Get the number of files in the directory
//---------------------------------------------------------------------
static int16_t buram_get_num_files(struct buram *brm)
{
	if(brm->size >= 64)
		return buram_read_repeat_code(brm->top_of_dir + 0x18, 4);
	else
		return -1;
}

//=====================================================================
// Update the free file and block counters
//---------------------------------------------------------------------
static int16_t buram_update_counters(struct buram *brm, int delete, int16_t block_delta)
{
	int16_t num_files = buram_get_num_files(brm);
	int16_t free_blocks = buram_get_free_blocks(brm);
	if(delete)
	{
		num_files--;
		if(num_files & 1)
			free_blocks++;
		free_blocks += block_delta;
	}
	else
	{
		if(num_files & 1)
			free_blocks--;
		num_files++;
		free_blocks -= block_delta;
	}
	buram_write_repeat_code(brm->top_of_dir + 0x10, 4, free_blocks);
	buram_write_repeat_code(brm->top_of_dir + 0x18, 4, num_files);
}

//=====================================================================
// Read a file descriptor
//---------------------------------------------------------------------
static void buram_read_file_desc(uint8_t *buf, struct buram_file *file)
{
	for(int i = 0; i < 11; i++)
		file->filename[i] = buf[i];
	file->use_ecc = buf[11];
	file->start_block = (buf[12] << 8) | buf[13];
	file->size = (buf[14] << 8) | buf[15];
}

//=====================================================================
// Write a file descriptor
//---------------------------------------------------------------------
static void buram_write_file_desc(struct buram_file *file, uint8_t *buf)
{
	for(int i = 0; i < 11; i++)
		buf[i] = file->filename[i];
	buf[11] = file->use_ecc;
	buf[12] = file->start_block >> 8;
	buf[13] = file->start_block;
	buf[14] = file->size >> 8;
	buf[15] = file->size;
}

//=====================================================================
// Initialize backup RAM context
//---------------------------------------------------------------------
int buram_init(struct buram* brm, uint8_t *data, uint32_t size, uint8_t **format_str)
{
	static const uint8_t polygen_rs8[12] = {87, 166, 113, 75, 198, 25, 167, 114, 76, 199, 26, 1};
	static const uint8_t polygen_rs6[12] = {20, 58, 56, 18, 26, 6, 59, 57, 19, 27, 7, 1};
	buram_rs_init(&brm->rs8, 0x1D, 8, polygen_rs8);
	buram_rs_init(&brm->rs6, 3, 6, polygen_rs6);
	buram_crc_init(brm);

	brm->data = data;
	brm->size = 0;
	if(data)
	{
		// Read format
		brm->size = size;
		brm->top_of_dir = size - 0x40;
		// The original MCD BRAM code also checks the format here. We omit that check...
		if(format_str)
		{
			bram_to_mem(*format_str, brm->top_of_dir + 0x20, 11);
			(*format_str)[11] = 0;
		}
		return 0;
	}
	return 1;
}

//=====================================================================
// Return format, number of free blocks and number of files
//---------------------------------------------------------------------
int buram_stat(struct buram* brm, struct buram_stat* stat)
{
	int return_val = 1;
	int16_t free_blocks = -1;
	int16_t num_files = -1;
	if(brm->size)
	{
		int16_t free_blocks = buram_get_free_blocks(brm);
		int16_t num_files = buram_get_num_files(brm);
		if(free_blocks >= 0 && num_files >= 0)
		{
			// Get the format...
			if(stat)
			{
				bram_to_mem(stat->format, brm->top_of_dir + 0x20, 11);
				stat->format[11] = 0;
				bram_to_mem(stat->volume, brm->top_of_dir, 11);
				stat->volume[11] = 0;
				stat->num_free_blocks = free_blocks;
				stat->num_files = num_files;
			}
			return_val = 0;
		}
	}
	return return_val;
}

//=====================================================================
// Search for a file and return file information
//---------------------------------------------------------------------
int buram_search(struct buram *brm, struct buram_file *file, char *filename)
{
	int files_left = buram_get_num_files(brm);
	uint32_t pos = brm->top_of_dir - 0x20;
	while(files_left > 0)
	{
		uint8_t *buf = buram_decode_buffer(brm, pos);
		if(!memcmp(filename, buf, 11))
		{
			buram_read_file_desc(buf, file);
			return 0;
		}
		pos -= 0x20;
		files_left--;
	}
	return -1;
}

//=====================================================================
// Delete a file
//---------------------------------------------------------------------
int buram_delete(struct buram *brm, char *filename)
{
	struct buram_file file;
	int files_left = buram_get_num_files(brm);
	uint32_t pos = brm->top_of_dir - 0x20;
	while(files_left > 0)
	{
		uint8_t *buf = buram_decode_buffer(brm, pos);
		if(!memcmp(filename, buf, 11))
		{
			buram_read_file_desc(buf, &file);
			uint16_t shift_size = file.size;
			while(files_left > 1)
			{
				uint8_t write_buf[16];
				buf = buram_decode_buffer(brm, pos - 0x20);
				buram_read_file_desc(buf, &file);
				file.start_block -= shift_size;
				buram_write_file_desc(&file, write_buf);
				buram_encode_buffer(brm, pos, write_buf, 0x10);
				bram_move(file.start_block * 64,
						(file.start_block + shift_size) * 64,
						file.size * 64);
				pos -= 0x20;
				files_left--;
			}
			buram_update_counters(brm, 1, shift_size);
			return 0;
		}
		pos -= 0x20;
		files_left--;
	}
	return -1; // No files deleted.
}

//=====================================================================
// Format
//---------------------------------------------------------------------
int buram_format(struct buram *brm, uint8_t *volume)
{
	// The BIOS always sets this to spaces, I think this might be supposed to be the volume name
	// though.
	static const uint8_t initial_volume[11] = "___________";
	// Perhaps this is supposed to indicate the block size, however the BIOS does not use it.
	static const uint8_t initial_unknown[5] = {0x00,0x00,0x00,0x00,0x40};
	// Format and media type
	static const uint8_t initial_format[32] = "SEGA_CD_ROM\x00\x01\x00\x00\x00RAM_CARTRIDGE___";
	if(brm->data)
	{
		// Last block contains the footer, first block is reserved. The remaining block is reserved
		// for the first file in the directory, hence the # of free blocks is the total minus 3.
		uint16_t free_blocks = (brm->size / 64) - 3;
		mem_to_bram(brm->top_of_dir, volume ? volume : initial_volume, 11);
		mem_to_bram(brm->top_of_dir + 0x0b, initial_unknown, 5);
		buram_write_repeat_code(brm->top_of_dir + 0x10, 4, free_blocks);
		buram_write_repeat_code(brm->top_of_dir + 0x18, 4, 0);
		mem_to_bram(brm->top_of_dir + 0x20, initial_format, 32);
		return 0;
	}
	return -1;
}

//=====================================================================
// Read a file
//---------------------------------------------------------------------
int buram_read(struct buram *brm, uint8_t *output, char *filename, long pos, long size)
{
	struct buram_file file;
	int status = buram_search(brm, &file, filename);
	if(!status)
	{
		if(size == 0)
			size = file.size;
		if(pos + size > file.size)
			size = file.size - pos;

		pos += file.start_block;
		if((pos + size) * 64 > brm->size)
			return -1;

		if(file.use_ecc)
		{
			while(size--)
			{
				uint8_t *buffer = buram_decode_buffer(brm, pos * 64);
				status |= brm->rs_status & 12;
				memcpy(output, buffer, 32);
				output += 32;
				pos++;
			}
		}
		else if(size)
		{
			bram_to_mem(output, pos * 64, size * 64);
		}
	}
	return status;
}

//=====================================================================
// Write a file
//---------------------------------------------------------------------
int buram_write(struct buram *brm, struct buram_file *file, uint8_t *input)
{
	// Doing buram_search before buram_delete seems pointless, but it's done
	// so we can check if we have enough blocks before deleting the existing
	// file.
	int free_blocks = buram_get_free_blocks(brm);

	struct buram_file last_file;
	int result = buram_search(brm, &last_file, file->filename);
	if(!result)
	{
		if(free_blocks + last_file.size >= file->size)
			buram_delete(brm, last_file.filename);
		else
			return -1;
	}
	else
	{
		if(free_blocks < file->size)
			return -1;
	}

	int num_files = buram_get_num_files(brm);
	uint32_t pos = brm->top_of_dir - 0x20 - (num_files * 0x20);
	file->start_block = 1; // we start writing from block 1

	if(num_files)
	{
		uint8_t *buf = buram_decode_buffer(brm, pos + 0x20);
		buram_read_file_desc(buf, &last_file);
		file->start_block = last_file.start_block + last_file.size;
	}

	uint8_t write_buf[16];
	buram_write_file_desc(file, write_buf);
	buram_encode_buffer(brm, pos, write_buf, 0x10);

	if(file->use_ecc)
	{
		for(int i = 0; i < file->size; i++)
			buram_encode_buffer(brm, (file->start_block + i) * 64, input + i * 32, 32);
	}
	else
	{
		mem_to_bram(file->start_block * 64, input, file->size * 64);
	}

	buram_update_counters(brm, 0, file->size);
	return 0;
}

//=====================================================================
// List directory. Supports wildcard patterns using '*'.
//---------------------------------------------------------------------
int buram_dir(struct buram *brm, struct buram_file *file, char *pattern, long skip, long size)
{
	int size_left = size;
	int files_left = buram_get_num_files(brm);
	uint32_t pos = brm->top_of_dir - 0x20;
	while(files_left > 0)
	{
		uint8_t *buf = buram_decode_buffer(brm, pos);
		int match = 0;
		while(match < 11)
		{
			if(pattern[match] == '*')
				match = 11;
			else if(pattern[match] == buf[match])
				match++;
			else
				break;
		}
		if(match == 11)
		{
			if(skip)
			{
				skip--;
			}
			else if(size_left)
			{
				for(int i = 0; i < 11; i++)
					file->filename[i] = buf[i];
				file->use_ecc = buf[11];
				file->start_block = (buf[12] << 8) | buf[13];
				file->size = (buf[14] << 8) | buf[15];
				file++;
				size_left--;
			}
		}
		pos -= 0x20;
		files_left--;
	}
	return size - size_left;
}

//=====================================================================
// Convert filename from ASCII to BURAM format
//---------------------------------------------------------------------
// le contexte doit tenir dans la zone reservee par link.ld (0x5400-0x547F)
_Static_assert(sizeof(struct buram) <= 0x80, "struct buram trop grand pour 0x5400-0x547F");

