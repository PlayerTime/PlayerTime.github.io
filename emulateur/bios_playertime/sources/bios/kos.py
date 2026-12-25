#!/usr/bin/env python3
"""Compresseur Kosinski minimal (format public documenté par la communauté Sonic) :
octets littéraux + copies arrière (inline courtes et pleines). Sert aux cartouches Mega CD
(mode 1) qui décompressent le programme du 2e 68000 depuis le BIOS."""
import sys

class W:
    def __init__(s):
        s.out = bytearray(); s.desc_pos = None; s.bits = 0; s.nb = 0
        s._new_desc()
    def _new_desc(s):
        s.desc_pos = len(s.out); s.out += b'\0\0'; s.bits = 0; s.nb = 0
    def bit(s, b):
        s.bits |= (b & 1) << s.nb; s.nb += 1
        if s.nb == 16:
            s.out[s.desc_pos] = s.bits & 0xFF; s.out[s.desc_pos + 1] = s.bits >> 8
            s._new_desc()          # le décompresseur recharge tout de suite après le 16e bit
    def byte(s, b): s.out.append(b & 0xFF)
    def finish(s):
        s.out[s.desc_pos] = s.bits & 0xFF; s.out[s.desc_pos + 1] = s.bits >> 8

def compress(data):
    w = W(); i = 0; n = len(data)
    while i < n:
        best_len, best_off = 0, 0
        lo = max(0, i - 0x2000)
        # recherche simple de la plus longue copie (limitée pour rester rapide)
        maxlen = min(256, n - i)
        j = i - 1
        while j >= lo and best_len < maxlen:
            if data[j] == data[i]:
                l = 1
                while l < maxlen and data[j + l] == data[i + l]:
                    l += 1
                if l > best_len:
                    best_len, best_off = l, i - j
            j -= 1
        if best_len >= 2 and best_off <= 0x100 and best_len <= 5:
            w.bit(0); w.bit(0)
            c = best_len - 2
            w.bit((c >> 1) & 1); w.bit(c & 1)
            w.byte(0x100 - best_off)
            i += best_len
        elif best_len >= 3:
            off = -best_off & 0x1FFF
            w.bit(0); w.bit(1)
            if best_len <= 9:
                w.byte(off & 0xFF); w.byte(((off >> 5) & 0xF8) | (best_len - 2))
            else:
                w.byte(off & 0xFF); w.byte((off >> 5) & 0xF8); w.byte(best_len - 1)
            i += best_len
        else:
            w.bit(1); w.byte(data[i]); i += 1
    w.bit(0); w.bit(1); w.byte(0x00); w.byte(0xF0); w.byte(0x00)
    w.finish()
    return bytes(w.out)

def decompress(src):
    """Copie fidèle de l'algorithme (pour vérifier)."""
    p = 0; out = bytearray()
    def rd():
        nonlocal p
        v = src[p] | (src[p + 1] << 8); p += 2; return v
    desc = rd(); cnt = 16
    def bit():
        nonlocal desc, cnt
        b = desc & 1; desc >>= 1; cnt -= 1
        if cnt == 0:
            desc = rd(); cnt = 16
        return b
    while True:
        if bit():
            out.append(src[p]); p += 1; continue
        if bit():
            lo = src[p]; hi = src[p + 1]; p += 2
            off = ((hi & 0xF8) << 5) | lo; off -= 0x2000
            c = hi & 7
            if c == 0:
                c = src[p]; p += 1
                if c == 0: break
                if c == 1: continue
                c += 1
            else:
                c += 2
        else:
            c = (bit() << 1); c |= bit(); c += 2
            off = src[p] - 0x100; p += 1
        for _ in range(c):
            out.append(out[off])
    return bytes(out)

if __name__ == '__main__':
    d = open(sys.argv[1], 'rb').read()
    k = compress(d)
    assert decompress(k) == d
    open(sys.argv[2], 'wb').write(k)
    print('kosinski: %d -> %d octets' % (len(d), len(k)))
