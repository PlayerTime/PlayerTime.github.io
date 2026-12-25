/* Player Time Mega CD BIOS - _BURAM ($5F16) glue
 * Converts the register interface (documented in public Mega CD
 * developer docs, e.g. megadev bram.def.h) to the buram library calls. */
#include <stdint.h>
#include <stddef.h>

struct buram_file { uint8_t filename[11]; uint8_t use_ecc; uint16_t start_block; uint16_t size; };
struct buram_stat { uint8_t format[12]; uint8_t volume[12]; uint16_t num_free_blocks; uint16_t num_files; };
struct buram;
int buram_init(struct buram* brm, uint8_t *data, uint32_t size, uint8_t **format_str);
int buram_stat(struct buram* brm, struct buram_stat* stat);
int buram_search(struct buram *brm, struct buram_file *file, char *filename);
int buram_delete(struct buram *brm, char *filename);
int buram_format(struct buram *brm, uint8_t *volume);
int buram_read(struct buram *brm, uint8_t *output, char *filename, long pos, long size);
int buram_write(struct buram *brm, struct buram_file *file, uint8_t *input);
int buram_dir(struct buram *brm, struct buram_file *file, char *pattern, long skip, long size);

void *memcpy(void *d, const void *s, size_t n) { uint8_t *p = d; const uint8_t *q = s; while(n--) *p++ = *q++; return d; }
int memcmp(const void *a, const void *b, size_t n) { const uint8_t *p = a, *q = b; while(n--) { if(*p != *q) return *p - *q; p++; q++; } return 0; }

struct regs { uint32_t d0, d1, a0, a1; };

extern uint8_t buram_ctx[];          /* struct buram, placed by the linker script */
#define BRM ((struct buram *)buram_ctx)
#define BRAM_SIZE 0x2000             /* internal backup RAM: 8 KB */
#ifndef BRAM_BASE
#define BRAM_BASE 0xFE0001UL
#endif

static uint8_t inited;
static const char fmt_id[11] = "SEGA_CD_ROM";

static int formatted(void)
{
	volatile uint8_t *p = (volatile uint8_t *)BRAM_BASE + (uint32_t)(BRAM_SIZE - 0x20) * 2;
	for(int i = 0; i < 11; i++)
		if(p[i * 2] != (uint8_t)fmt_id[i]) return 0;
	struct buram_stat st;
	return buram_stat(BRM, &st) == 0;
}

static void ensure_init(void)
{
	if(!inited)
	{
		buram_init(BRM, (uint8_t *)BRAM_BASE, BRAM_SIZE, NULL);
		/* no BIOS menu: an unformatted internal RAM is formatted at once */
		if(!formatted())
			buram_format(BRM, NULL);
		inited = 1;
	}
}

static void copy_name(char *dst, const char *src)
{
	/* 11 characters, a shorter name ends with 0: pad like the directory */
	int i = 0;
	for(; i < 11 && src[i]; i++) dst[i] = src[i];
	for(; i < 11; i++) dst[i] = 0;
}

/* returns 0 = carry clear, 1 = carry set */
int bios_buram(uint16_t fn, struct regs *r)
{
	struct buram_file f;
	struct buram_stat st;
	char name[12];
	ensure_init();
	switch(fn)
	{
	case 0: /* BRMINIT */
	{
		uint8_t *s = (uint8_t *)r->a1;
		if(s) { for(int i = 0; i < 11; i++) s[i] = fmt_id[i]; s[11] = 0; }
		r->d0 = (r->d0 & 0xFFFF0000) | (BRAM_SIZE >> 12);
		if(formatted()) { r->d1 &= 0xFFFF0000; r->d1 |= 2; return 0; }
		r->d1 = (r->d1 & 0xFFFF0000) | 1;
		return 1;
	}
	case 1: /* BRMSTAT */
		if(buram_stat(BRM, &st)) return 1;
		r->d0 = (r->d0 & 0xFFFF0000) | st.num_free_blocks;
		r->d1 = (r->d1 & 0xFFFF0000) | st.num_files;
		if(r->a1) { uint8_t *s = (uint8_t *)r->a1; for(int i = 0; i < 12; i++) s[i] = st.volume[i]; }
		return 0;
	case 2: /* BRMSERCH */
		copy_name(name, (const char *)r->a0);
		if(buram_search(BRM, &f, name)) return 1;
		r->d0 = (r->d0 & 0xFFFF0000) | f.size;
		r->d1 = (r->d1 & 0xFFFFFF00) | (f.use_ecc ? 0xFF : 0);
		r->a0 = BRAM_BASE + (uint32_t)f.start_block * 128;
		return 0;
	case 3: /* BRMREAD */
		copy_name(name, (const char *)r->a0);
		if(buram_search(BRM, &f, name)) return 1;
		if(buram_read(BRM, (uint8_t *)r->a1, name, 0, 0) & ~2) return 1;
		r->d0 = (r->d0 & 0xFFFF0000) | f.size;
		r->d1 = (r->d1 & 0xFFFFFF00) | (f.use_ecc ? 0xFF : 0);
		return 0;
	case 4: /* BRMWRITE */
	{
		const uint8_t *p = (const uint8_t *)r->a0;
		copy_name((char *)f.filename, (const char *)p);
		f.use_ecc = p[11] ? 0xFF : 0;
		f.size = (p[12] << 8) | p[13];
		return buram_write(BRM, &f, (uint8_t *)r->a1) ? 1 : 0;
	}
	case 5: /* BRMDEL */
		copy_name(name, (const char *)r->a0);
		return buram_delete(BRM, name) ? 1 : 0;
	case 6: /* BRMFORMAT */
		buram_format(BRM, NULL);
		return 0;
	case 7: /* BRMDIR */
	{
		/* pattern a0, buffer a1 (16 bytes per entry), d1 = skip<<16 | size */
		const char *pat = (const char *)r->a0;
		char pattern[12];
		int i = 0;
		for(; i < 11 && pat[i]; i++) pattern[i] = pat[i];
		for(; i < 11; i++) pattern[i] = (i && pattern[i-1] == '*') ? '*' : 0;
		uint16_t skip = r->d1 >> 16, size = r->d1 & 0xFFFF;
		uint16_t room = size / 16;
		uint8_t *out = (uint8_t *)r->a1;
		int got = 0;
		while(1)
		{
			if(buram_dir(BRM, &f, pattern, skip + got, 1) != 1) break;
			if(got >= room) return 1;
			for(i = 0; i < 11; i++) out[i] = f.filename[i];
			out[11] = 0;
			out[12] = f.start_block >> 8; out[13] = f.start_block;
			out[14] = f.size >> 8; out[15] = f.size;
			out += 16; got++;
		}
		return 0;
	}
	case 8: /* BRMVERIFY */
	{
		const uint8_t *p = (const uint8_t *)r->a0;
		const uint8_t *data = (const uint8_t *)r->a1;
		copy_name(name, (const char *)p);
		if(buram_search(BRM, &f, name)) { r->d0 &= 0xFFFF0000; return 1; }
		uint16_t blocks = (p[12] << 8) | p[13];
		uint16_t bsize = f.use_ecc ? 32 : 64;
		uint8_t tmp[64];
		/* compare block by block through a small buffer */
		for(uint16_t b = 0; b < blocks; b++)
		{
			if(buram_read(BRM, tmp, name, b, 1) & ~2) { r->d0 = (r->d0 & 0xFFFF0000) | 0xFF; return 1; }
			for(int k = 0; k < bsize; k++)
				if(tmp[k] != data[b * bsize + k]) { r->d0 = (r->d0 & 0xFFFF0000) | 0xFF; return 1; }
		}
		return 0;
	}
	}
	return 1;
}
