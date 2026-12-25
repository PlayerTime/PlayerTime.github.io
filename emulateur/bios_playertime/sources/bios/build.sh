#!/bin/sh
set -e
cd "$(dirname "$0")"
sh ../buram/build.sh
AS="m68k-linux-gnu-as -m68000 --register-prefix-optional"
$AS -o sub.o sub.s
m68k-linux-gnu-ld -e 0 -Ttext=0 --oformat binary -o sub.bin sub.o
python3 kos.py sub.bin sub.kos
$AS -o main.o main.s
m68k-linux-gnu-ld -e 0 -Ttext=0 --oformat binary -o bios_playertime.bin main.o
ls -la bios_playertime.bin
# copie sous les trois noms attendus par Genesis Plus GX (dossier bios_playertime)
for r in J U E; do cp bios_playertime.bin ../../bios_CD_$r.bin; done
