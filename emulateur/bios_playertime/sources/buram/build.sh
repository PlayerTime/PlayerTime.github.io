#!/bin/sh
set -e
cd "$(dirname "$0")"
CF="-m68000 -mstrict-align -fno-store-merging -Os -ffreestanding -fno-pic -fno-builtin -nostdlib -fomit-frame-pointer -ffunction-sections -Wall -Wno-unused -Wno-pointer-sign -Wno-return-type"
m68k-linux-gnu-gcc $CF -c buram_mcd.c -o buram_mcd.o
m68k-linux-gnu-gcc $CF -c glue.c -o glue.o
m68k-linux-gnu-ld -T link.ld -o buram.elf glue.o buram_mcd.o
m68k-linux-gnu-nm buram.elf | grep -q "^00001800 T bios_buram"
m68k-linux-gnu-objcopy -O binary -j .text buram.elf buram.bin
