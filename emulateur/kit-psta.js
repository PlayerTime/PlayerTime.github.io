// Phantasy Star II – Aventures textuelles (traduction Player Time) : assemblage du kit dans le
// navigateur, à partir de la ROM menu et des ROM japonaises du joueur. Rien de Sega n'est livré :
// tout ce qui vient des jeux est pris dans les ROM du joueur, ici, sur son appareil.
//
// Ce fichier est la traduction fidèle, ligne à ligne, des outils Python du kit, qui font foi :
//   outils/md_emu.py   -> class MD (mini émulateur Mega Drive : 68000 + VDP, sans Z80 ni son)
//   outils/capture.py  -> capturer()
//   outils/menu.py     -> tuilesLogo() (logo_tiles, d'après le modèle de recette.json)
//   outils/assembler.py-> identifier(), ajouter(), somme()
// Le résultat doit être identique octet pour octet à « python outils/assembler.py ».

const M32 = (x) => x >>> 0;
const MASK = [0xff, 0xffff, 0xffffffff];
const MSB = [0x80, 0x8000, 0x80000000];
const NB = [1, 2, 4];
const msk = (v, size) => (size === 2 ? v >>> 0 : v & MASK[size]);

class Halt extends Error {}

// ============================================================================ VDP (md_emu.VDP)
class VDP {
  constructor(md) {
    this.md = md;
    this.vram = new Uint8Array(0x10000);
    this.cram = new Array(64).fill(0);
    this.vsram = new Array(40).fill(0);
    this.reg = new Array(24).fill(0);
    this.pending = false;
    this.code = 0;
    this.addr = 0;
    this.vblank = false;
    this.fill_pending = false;
  }
  ctrl_write(v) {
    if (this.pending) {
      this.pending = false;
      this.code = (this.code & 3) | ((v >> 2) & 0x3c);
      this.addr = (this.addr & 0x3fff) | ((v & 3) << 14);
      if (this.code & 0x20 && this.reg[1] & 0x10) this.dma();
      return;
    }
    if ((v & 0xc000) === 0x8000) {
      const r = (v >> 8) & 0x1f;
      if (r < 24) this.reg[r] = v & 0xff;
      this.code &= 0x3c;
      return;
    }
    this.pending = true;
    this.code = (this.code & 0x3c) | ((v >> 14) & 3);
    this.addr = (this.addr & 0xc000) | (v & 0x3fff);
  }
  dma() {
    const r = this.reg;
    let length = r[19] | (r[20] << 8);
    if (length === 0) length = 0x10000;
    const mode = r[23] >> 6;
    if (mode < 2) {
      let src = (r[21] | (r[22] << 8) | ((r[23] & 0x7f) << 16)) * 2;
      for (let i = 0; i < length; i++) {
        const w = this.md.read16(src & 0xffffff);
        this.write_data(w);
        src += 2;
      }
      const s = Math.floor(src / 2);
      r[21] = s & 0xff;
      r[22] = (s >> 8) & 0xff;
      r[19] = r[20] = 0;
    } else if (mode === 2) {
      this.fill_pending = true;
    } else {
      let src = r[21] | (r[22] << 8);
      for (let i = 0; i < length; i++) {
        this.vram[this.addr & 0xffff] = this.vram[src & 0xffff];
        src += 1;
        this.addr = (this.addr + r[15]) & 0xffff;
      }
      r[19] = r[20] = 0;
    }
    this.code &= ~0x20 & 0x3f;
  }
  write_data(v) {
    this.pending = false;
    if (this.fill_pending) {
      this.fill_pending = false;
      const r = this.reg;
      let length = r[19] | (r[20] << 8);
      if (length === 0) length = 0x10000;
      let a = this.addr;
      this.vram[a & 0xffff] = v & 0xff;
      this.vram[(a ^ 1) & 0xffff] = v >> 8;
      const hi = v >> 8;
      for (let i = 0; i < length; i++) {
        this.vram[(a ^ 1) & 0xffff] = hi;
        a = (a + r[15]) & 0xffff;
      }
      this.addr = a;
      r[19] = r[20] = 0;
      return;
    }
    const c = this.code & 0xf;
    const a = this.addr;
    if (c === 1) {
      if (a & 1) v = ((v & 0xff) << 8) | (v >> 8);
      this.vram[a & 0xfffe] = v >> 8;
      this.vram[(a & 0xfffe) + 1] = v & 0xff;
    } else if (c === 3) {
      this.cram[(a >> 1) & 63] = v & 0xeee;
    } else if (c === 5) {
      const i = a >> 1;
      if (i < 40) this.vsram[i] = v & 0x7ff;
    }
    this.addr = (a + this.reg[15]) & 0xffff;
  }
  read_data() {
    this.pending = false;
    const c = this.code & 0xf;
    const a = this.addr;
    let v;
    if (c === 0) v = (this.vram[a & 0xfffe] << 8) | this.vram[(a & 0xfffe) + 1];
    else if (c === 8) v = this.cram[(a >> 1) & 63];
    else if (c === 4) v = this.vsram[(a >> 1) % 40];
    else v = 0;
    this.addr = (a + this.reg[15]) & 0xffff;
    return v;
  }
  status() {
    this.pending = false;
    let s = 0x3400 | 0x200;
    if (this.vblank) s |= 0x8;
    if (this.md.vint_pending) s |= 0x80;
    return s;
  }
}

// ============================================================================ MD (md_emu.MD)
export class MD {
  constructor(rom) {
    this.rom = new Uint8Array(Math.max(0x400000, rom.length));
    this.rom.set(rom);
    this.ram = new Uint8Array(0x10000);
    this.zram = new Uint8Array(0x2000);
    this.vdp = new VDP(this);
    this.D = new Array(8).fill(0);
    this.A = new Array(8).fill(0);
    this.pc = 0;
    this.S = 1;
    this.IPL = 7;
    this.X = this.N = this.Z = this.V = this.C = 0;
    this.other_sp = 0;
    this.stopped = false;
    this.vint_pending = false;
    this.pad = 0;
    this.th = 0x40;
    this.io_ctrl = 0;
    this.region = 0xa0;
    this.build();
    this.reset();
  }

  // ---------------- mémoire ----------------
  read8(a) {
    a &= 0xffffff;
    if (a < 0x400000) return this.rom[a];
    if (a >= 0xe00000) return this.ram[a & 0xffff];
    if (a >= 0xa00000 && a < 0xa10000) return this.zram[a & 0x1fff];
    if (a >= 0xa10000 && a < 0xa10020) return this.io_read(a);
    if (a === 0xa11100 || a === 0xa11101) return 0;
    if (a >= 0xc00000 && a < 0xc00020) {
      const w = this.read16(a & ~1);
      return !(a & 1) ? w >> 8 : w & 0xff;
    }
    return 0;
  }
  read16(a) {
    a &= 0xffffff;
    if (a < 0x400000) return (this.rom[a] << 8) | this.rom[a + 1];
    if (a >= 0xe00000) {
      a &= 0xffff;
      return (this.ram[a] << 8) | this.ram[(a + 1) & 0xffff];
    }
    if (a >= 0xc00000 && a < 0xc00020) {
      const p = a & 0x1f;
      if (p < 4) return this.vdp.read_data();
      if (p < 8) return this.vdp.status();
      if (p < 0x10) return 0; // hv()
      return 0;
    }
    if (a === 0xa11100) return 0;
    return (this.read8(a) << 8) | this.read8(a + 1);
  }
  read32(a) {
    return M32(this.read16(a) * 0x10000 + this.read16(a + 2));
  }
  write8(a, v) {
    a &= 0xffffff;
    if (a >= 0xe00000) { this.ram[a & 0xffff] = v & 0xff; return; }
    if (a >= 0xa00000 && a < 0xa10000) { this.zram[a & 0x1fff] = v & 0xff; return; }
    if (a >= 0xa10000 && a < 0xa10020) { this.io_write(a, v); return; }
    if (a >= 0xc00000 && a < 0xc00020) { this.write16(a & ~1, (v & 0xff) | ((v & 0xff) << 8)); }
  }
  write16(a, v) {
    a &= 0xffffff;
    v &= 0xffff;
    if (a >= 0xe00000) {
      a &= 0xffff;
      this.ram[a] = v >> 8;
      this.ram[(a + 1) & 0xffff] = v & 0xff;
      return;
    }
    if (a >= 0xc00000 && a < 0xc00020) {
      const p = a & 0x1f;
      if (p < 4) this.vdp.write_data(v);
      else if (p < 8) this.vdp.ctrl_write(v);
      return;
    }
    this.write8(a, v >> 8);
    this.write8(a + 1, v);
  }
  write32(a, v) {
    v = M32(v);
    this.write16(a, Math.floor(v / 0x10000));
    this.write16(a + 2, v & 0xffff);
  }
  io_read(a) {
    const p = a & 0x1f;
    if (p === 0 || p === 1) return this.region;
    if (p === 3) {
      const pad = this.pad;
      if (this.th & 0x40) {
        let v = 0x40;
        const [u, d, l, r, b, c] = [7, 6, 5, 4, 3, 2].map((s) => (pad >> s) & 1);
        v |= (c ? 0 : 0x20) | (b ? 0 : 0x10) | (r ? 0 : 8) | (l ? 0 : 4) | (d ? 0 : 2) | (u ? 0 : 1);
        return v;
      }
      const [u, d, , , , , A, S] = [7, 6, 5, 4, 3, 2, 1, 0].map((s) => (pad >> s) & 1);
      return (S ? 0 : 0x20) | (A ? 0 : 0x10) | (d ? 0 : 2) | (u ? 0 : 1);
    }
    if (p === 5) return 0x7f;
    if (p === 9) return this.io_ctrl;
    return 0;
  }
  io_write(a, v) {
    const p = a & 0x1f;
    if (p === 3) this.th = v & 0x40;
    else if (p === 9) this.io_ctrl = v;
  }

  // ---------------- CPU ----------------
  get_sr() {
    return (this.S << 13) | (this.IPL << 8) | (this.X << 4) | (this.N << 3) | (this.Z << 2) | (this.V << 1) | this.C;
  }
  set_sr(v) {
    const s = (v >> 13) & 1;
    if (s !== this.S) { const t = this.A[7]; this.A[7] = this.other_sp; this.other_sp = t; }
    this.S = s;
    this.IPL = (v >> 8) & 7;
    this.set_ccr(v);
  }
  set_ccr(v) {
    this.X = (v >> 4) & 1;
    this.N = (v >> 3) & 1;
    this.Z = (v >> 2) & 1;
    this.V = (v >> 1) & 1;
    this.C = v & 1;
  }
  reset() {
    this.A[7] = this.read32(0);
    this.pc = this.read32(4);
    this.S = 1;
    this.IPL = 7;
  }
  exception(vec, newipl = null) {
    const sr = this.get_sr();
    if (!this.S) { const t = this.A[7]; this.A[7] = this.other_sp; this.other_sp = t; this.S = 1; }
    this.A[7] = M32(this.A[7] - 4);
    this.write32(this.A[7], this.pc);
    this.A[7] = M32(this.A[7] - 2);
    this.write16(this.A[7], sr);
    if (newipl !== null) this.IPL = newipl;
    this.pc = this.read32(vec * 4);
    this.stopped = false;
  }
  fetch16() {
    const pc = this.pc;
    this.pc = (pc + 2) & 0xffffff;
    if (pc < 0x400000) return (this.rom[pc] << 8) | this.rom[pc + 1];
    return this.read16(pc);
  }
  fetch32() {
    const h = this.fetch16();
    return M32(h * 0x10000 + this.fetch16());
  }
  ea_addr(mode, reg, size) {
    if (mode === 2) return this.A[reg];
    if (mode === 3) {
      const a = this.A[reg];
      let inc = NB[size];
      if (reg === 7 && size === 0) inc = 2;
      this.A[reg] = M32(a + inc);
      return a;
    }
    if (mode === 4) {
      let dec = NB[size];
      if (reg === 7 && size === 0) dec = 2;
      this.A[reg] = M32(this.A[reg] - dec);
      return this.A[reg];
    }
    if (mode === 5) {
      let d = this.fetch16();
      if (d & 0x8000) d -= 0x10000;
      return M32(this.A[reg] + d);
    }
    if (mode === 6) return this.indexed(this.A[reg]);
    if (mode === 7) {
      if (reg === 0) {
        let d = this.fetch16();
        if (d & 0x8000) d = M32(d | 0xffff0000);
        return d;
      }
      if (reg === 1) return this.fetch32();
      if (reg === 2) {
        const base = this.pc;
        let d = this.fetch16();
        if (d & 0x8000) d -= 0x10000;
        return M32(base + d);
      }
      if (reg === 3) return this.indexed(this.pc);
    }
    throw new Halt('bad ea ' + mode + ' ' + reg + ' at ' + this.pc.toString(16));
  }
  indexed(base) {
    const ext = this.fetch16();
    const r = (ext >> 12) & 7;
    let x = ext & 0x8000 ? this.A[r] : this.D[r];
    if (!(ext & 0x800)) {
      x &= 0xffff;
      if (x & 0x8000) x -= 0x10000;
    }
    let d = ext & 0xff;
    if (d & 0x80) d -= 0x100;
    return M32(base + d + x);
  }
  rd(size, a) {
    if (size === 0) return this.read8(a);
    if (size === 1) return this.read16(a);
    return this.read32(a);
  }
  wr(size, a, v) {
    if (size === 0) this.write8(a, v);
    else if (size === 1) this.write16(a, v);
    else this.write32(a, v);
  }
  // renvoie [valeur, adresse ou null]
  read_ea(mode, reg, size) {
    if (mode === 0) return [msk(this.D[reg], size), null];
    if (mode === 1) return [msk(this.A[reg], size), null];
    if (mode === 7 && reg === 4) {
      if (size === 2) return [this.fetch32(), null];
      const v = this.fetch16();
      return [size === 0 ? v & 0xff : v, null];
    }
    const a = this.ea_addr(mode, reg, size);
    return [this.rd(size, a), a];
  }
  write_ea(mode, reg, size, v, addr = null) {
    v = msk(v, size);
    if (mode === 0) {
      this.D[reg] = size === 2 ? v : M32((this.D[reg] & ~MASK[size]) | v);
      return;
    }
    if (mode === 1) {
      this.A[reg] = size === 2 ? v : M32(v & 0x8000 ? v - 0x10000 : v);
      return;
    }
    if (addr === null) addr = this.ea_addr(mode, reg, size);
    this.wr(size, addr, v);
  }
  flags_logic(v, size) {
    v = msk(v, size);
    this.N = v & MSB[size] ? 1 : 0;
    this.Z = v === 0 ? 1 : 0;
    this.V = this.C = 0;
  }
  add(a, b, size, x = 0, keepz = false) {
    const m = MASK[size];
    const r = a + b + x;
    const res = msk(r, size);
    const sb = MSB[size];
    this.C = this.X = r > m ? 1 : 0;
    this.V = ~(a ^ b) & (a ^ res) & sb ? 1 : 0;
    this.N = res & sb ? 1 : 0;
    if (keepz) { if (res) this.Z = 0; } else this.Z = res === 0 ? 1 : 0;
    return res;
  }
  sub(a, b, size, x = 0, setx = true, keepz = false) {
    const r = a - b - x;
    const res = msk(r, size);
    const sb = MSB[size];
    const c = r < 0 ? 1 : 0;
    this.C = c;
    if (setx) this.X = c;
    this.V = (a ^ b) & (a ^ res) & sb ? 1 : 0;
    this.N = res & sb ? 1 : 0;
    if (keepz) { if (res) this.Z = 0; } else this.Z = res === 0 ? 1 : 0;
    return res;
  }
  cond(cc) {
    const { N, Z, V, C } = this;
    switch (cc) {
      case 0: return true;
      case 1: return false;
      case 2: return !C && !Z;
      case 3: return !!(C || Z);
      case 4: return !C;
      case 5: return !!C;
      case 6: return !Z;
      case 7: return !!Z;
      case 8: return !V;
      case 9: return !!V;
      case 10: return !N;
      case 11: return !!N;
      case 12: return N === V;
      case 13: return N !== V;
      case 14: return !Z && N === V;
      default: return !!(Z || N !== V);
    }
  }
  push32(v) {
    this.A[7] = M32(this.A[7] - 4);
    this.write32(this.A[7], v);
  }
  pop32() {
    const v = this.read32(this.A[7]);
    this.A[7] = M32(this.A[7] + 4);
    return v;
  }

  // -------- décodage --------
  build() {
    // la table est la même pour toutes les instances : on la construit une fois
    this.table = MD._table || (MD._table = Array.from({ length: 65536 }, (_, op) => this.decode(op)));
  }
  decode(op) {
    const hi = op >> 12;
    const mode = (op >> 3) & 7;
    const reg = op & 7;
    if (hi === 1 || hi === 2 || hi === 3) {
      const size = { 1: 0, 3: 1, 2: 2 }[hi];
      const dmode = (op >> 6) & 7;
      const dreg = (op >> 9) & 7;
      if (dmode === 1) return (m) => m.op_movea(size, mode, reg, dreg);
      return (m) => m.op_move(size, mode, reg, dmode, dreg);
    }
    if (hi === 7 && !(op & 0x100)) {
      const r = (op >> 9) & 7;
      let v = op & 0xff;
      if (v & 0x80) v = M32(v | 0xffffff00);
      return (m) => m.op_moveq(r, v);
    }
    if (hi === 6) {
      const cc = (op >> 8) & 15;
      const d = op & 0xff;
      return (m) => m.op_bcc(cc, d);
    }
    if (hi === 5) {
      const size = (op >> 6) & 3;
      if (size === 3) {
        const cc = (op >> 8) & 15;
        if (mode === 1) return (m) => m.op_dbcc(cc, reg);
        return (m) => m.op_scc(cc, mode, reg);
      }
      const q = ((op >> 9) & 7) || 8;
      const sub = op & 0x100;
      return (m) => m.op_addq(size, q, sub, mode, reg);
    }
    if (hi === 4) return this.decode4(op, mode, reg);
    if (hi === 0) return this.decode0(op, mode, reg);
    if (hi === 8 || hi === 9 || hi === 0xb || hi === 0xc || hi === 0xd) return this.decode_arith(op, hi, mode, reg);
    if (hi === 0xe) {
      const size = (op >> 6) & 3;
      if (size === 3) {
        const typ = (op >> 9) & 3;
        const left = op & 0x100;
        return (m) => m.op_shift_mem(typ, left, mode, reg);
      }
      const typ = (op >> 3) & 3;
      const left = op & 0x100;
      const cnt = (op >> 9) & 7;
      const isreg = op & 0x20;
      return (m) => m.op_shift(typ, left, size, cnt, isreg, reg);
    }
    return (m) => m.illegal(op);
  }
  illegal(op) {
    throw new Halt('illegal opcode ' + op.toString(16) + ' at ' + ((this.pc - 2) & 0xffffff).toString(16));
  }
  decode4(op, mode, reg) {
    if (op === 0x4e71) return () => {};
    if (op === 0x4e75) return (m) => m.op_rts();
    if (op === 0x4e73) return (m) => m.op_rte();
    if (op === 0x4e77) return (m) => m.op_rtr();
    if (op === 0x4e72) return (m) => m.op_stop();
    if (op === 0x4e70) return () => {};
    if ((op & 0xfff0) === 0x4e40) return (m) => m.exception(32 + (op & 15));
    if ((op & 0xfff8) === 0x4e50) return (m) => m.op_link(reg);
    if ((op & 0xfff8) === 0x4e58) return (m) => m.op_unlk(reg);
    if ((op & 0xfff8) === 0x4e60) return (m) => m.op_move_usp(reg, 0);
    if ((op & 0xfff8) === 0x4e68) return (m) => m.op_move_usp(reg, 1);
    if ((op & 0xffc0) === 0x4e80) return (m) => m.op_jsr(mode, reg);
    if ((op & 0xffc0) === 0x4ec0) return (m) => m.op_jmp(mode, reg);
    if ((op & 0xf1c0) === 0x41c0) { const r = (op >> 9) & 7; return (m) => m.op_lea(mode, reg, r); }
    if ((op & 0xf1c0) === 0x4180) { const r = (op >> 9) & 7; return (m) => m.op_chk(mode, reg, r); }
    if ((op & 0xfff8) === 0x4840) return (m) => m.op_swap(reg);
    if ((op & 0xffc0) === 0x4840) return (m) => m.op_pea(mode, reg);
    if ((op & 0xfff8) === 0x4880) return (m) => m.op_ext(reg, 1);
    if ((op & 0xfff8) === 0x48c0) return (m) => m.op_ext(reg, 2);
    if ((op & 0xfb80) === 0x4880) {
      const size = op & 0x40 ? 2 : 1;
      const tomem = !(op & 0x400);
      return (m) => m.op_movem(size, tomem, mode, reg);
    }
    if ((op & 0xffc0) === 0x46c0) return (m) => m.op_move_to_sr(mode, reg);
    if ((op & 0xffc0) === 0x44c0) return (m) => m.op_move_to_ccr(mode, reg);
    if ((op & 0xffc0) === 0x40c0) return (m) => m.op_move_from_sr(mode, reg);
    if ((op & 0xffc0) === 0x4ac0) return (m) => m.op_tas(mode, reg);
    if ((op & 0xffc0) === 0x4800) return (m) => m.op_nbcd(mode, reg);
    const sz = (op >> 6) & 3;
    if (sz !== 3) {
      const k = op & 0xff00;
      if (k === 0x4200) return (m) => m.op_clr(sz, mode, reg);
      if (k === 0x4400) return (m) => m.op_neg(sz, mode, reg, 0);
      if (k === 0x4000) return (m) => m.op_neg(sz, mode, reg, 1);
      if (k === 0x4600) return (m) => m.op_not(sz, mode, reg);
      if (k === 0x4a00) return (m) => m.op_tst(sz, mode, reg);
    }
    return (m) => m.illegal(op);
  }
  decode0(op, mode, reg) {
    if ((op & 0x138) === 0x108) return (m) => m.op_movep(op);
    if (op & 0x100) {
      const typ = (op >> 6) & 3;
      const r = (op >> 9) & 7;
      return (m) => m.op_bit(typ, 'd', r, mode, reg);
    }
    const top = (op >> 8) & 15;
    if (top === 8) {
      const typ = (op >> 6) & 3;
      return (m) => m.op_bit(typ, 'i', 0, mode, reg);
    }
    const size = (op >> 6) & 3;
    if (size === 3) return (m) => m.illegal(op);
    if (mode === 7 && reg === 4) return (m) => m.op_imm_sr(top, size);
    if ([0, 2, 4, 6, 10, 12].includes(top)) return (m) => m.op_imm(top, size, mode, reg);
    return (m) => m.illegal(op);
  }
  decode_arith(op, hi, mode, reg) {
    const dr = (op >> 9) & 7;
    const opm = (op >> 6) & 7;
    if ((hi === 9 || hi === 0xd || hi === 0xb) && (opm === 3 || opm === 7)) {
      const size = opm === 3 ? 1 : 2;
      return (m) => m.op_adda(hi, size, mode, reg, dr);
    }
    if ((hi === 8 || hi === 0xc) && (opm === 3 || opm === 7)) return (m) => m.op_muldiv(hi, opm, mode, reg, dr);
    if (hi === 0xc && (opm === 5 || opm === 6) && (mode === 0 || mode === 1)) return (m) => m.op_exg(op);
    if ((hi === 8 || hi === 0xc) && opm === 4 && (mode === 0 || mode === 1)) return (m) => m.op_bcd(hi, mode, reg, dr);
    const size = opm & 3;
    if ((hi === 9 || hi === 0xd) && opm >= 4 && (mode === 0 || mode === 1)) return (m) => m.op_addx(hi, size, mode, reg, dr);
    if (hi === 0xb && opm >= 4 && mode === 1) return (m) => m.op_cmpm(size, reg, dr);
    const todst = opm >= 4;
    return (m) => m.op_arith(hi, size, todst, mode, reg, dr);
  }

  // -------- implémentations --------
  op_move(size, mode, reg, dmode, dreg) {
    const [v] = this.read_ea(mode, reg, size);
    this.write_ea(dmode, dreg, size, v);
    this.flags_logic(v, size);
  }
  op_movea(size, mode, reg, dreg) {
    let [v] = this.read_ea(mode, reg, size);
    if (size === 1 && v & 0x8000) v = M32(v | 0xffff0000);
    this.A[dreg] = M32(v);
  }
  op_moveq(r, v) {
    this.D[r] = v;
    this.flags_logic(v, 2);
  }
  op_bcc(cc, d) {
    const base = this.pc;
    if (d === 0) {
      d = this.fetch16();
      if (d & 0x8000) d -= 0x10000;
    } else if (d & 0x80) d -= 0x100;
    if (cc === 1) {
      this.push32(this.pc);
      this.pc = (base + d) & 0xffffff;
    } else if (this.cond(cc)) this.pc = (base + d) & 0xffffff;
  }
  op_dbcc(cc, reg) {
    const base = this.pc;
    let d = this.fetch16();
    if (d & 0x8000) d -= 0x10000;
    if (this.cond(cc)) return;
    const v = (this.D[reg] - 1) & 0xffff;
    this.D[reg] = M32((this.D[reg] & 0xffff0000) | v);
    if (v !== 0xffff) this.pc = (base + d) & 0xffffff;
  }
  op_scc(cc, mode, reg) {
    this.write_ea(mode, reg, 0, this.cond(cc) ? 0xff : 0);
  }
  op_addq(size, q, sub, mode, reg) {
    if (mode === 1) {
      this.A[reg] = M32(sub ? this.A[reg] - q : this.A[reg] + q);
      return;
    }
    const [v, a] = this.read_ea(mode, reg, size);
    const r = sub ? this.sub(v, q, size) : this.add(v, q, size);
    this.write_ea(mode, reg, size, r, a);
  }
  op_rts() { this.pc = this.pop32() & 0xffffff; }
  op_rte() {
    const sr = this.read16(this.A[7]);
    this.A[7] = M32(this.A[7] + 2);
    const pc = this.pop32();
    this.set_sr(sr);
    this.pc = pc & 0xffffff;
  }
  op_rtr() {
    const c = this.read16(this.A[7]);
    this.A[7] = M32(this.A[7] + 2);
    this.set_ccr(c);
    this.pc = this.pop32() & 0xffffff;
  }
  op_stop() {
    const v = this.fetch16();
    this.set_sr(v);
    this.stopped = true;
  }
  op_link(reg) {
    let d = this.fetch16();
    if (d & 0x8000) d -= 0x10000;
    this.push32(this.A[reg]);
    this.A[reg] = this.A[7];
    this.A[7] = M32(this.A[7] + d);
  }
  op_unlk(reg) {
    this.A[7] = this.A[reg];
    this.A[reg] = this.pop32();
  }
  op_move_usp(reg, tou) {
    if (tou) this.A[reg] = this.other_sp;
    else this.other_sp = this.A[reg];
  }
  op_jsr(mode, reg) {
    const a = this.ea_addr(mode, reg, 2);
    this.push32(this.pc);
    this.pc = a & 0xffffff;
  }
  op_jmp(mode, reg) { this.pc = this.ea_addr(mode, reg, 2) & 0xffffff; }
  op_lea(mode, reg, r) { this.A[r] = M32(this.ea_addr(mode, reg, 2)); }
  op_pea(mode, reg) {
    const a = this.ea_addr(mode, reg, 2);
    this.push32(a);
  }
  op_chk(mode, reg, r) {
    let [v] = this.read_ea(mode, reg, 1);
    let d = this.D[r] & 0xffff;
    if (d & 0x8000) d -= 0x10000;
    if (v & 0x8000) v -= 0x10000;
    if (d < 0 || d > v) {
      this.N = d < 0 ? 1 : 0;
      this.exception(6);
    }
  }
  op_swap(reg) {
    const v = this.D[reg];
    const r = M32(((v >>> 16) | (v << 16)));
    this.D[reg] = r;
    this.flags_logic(r, 2);
  }
  op_ext(reg, size) {
    const v = this.D[reg];
    if (size === 1) {
      let b = v & 0xff;
      if (b & 0x80) b |= 0xff00;
      this.D[reg] = M32((v & 0xffff0000) | b);
      this.flags_logic(b, 1);
    } else {
      let w = v & 0xffff;
      if (w & 0x8000) w = M32(w | 0xffff0000);
      this.D[reg] = w;
      this.flags_logic(w, 2);
    }
  }
  op_movem(size, tomem, mode, reg) {
    const mask = this.fetch16();
    const n = NB[size];
    if (tomem) {
      if (mode === 4) {
        let a = this.A[reg];
        for (let i = 0; i < 16; i++) {
          if (mask & (1 << i)) {
            const r = 15 - i;
            a = M32(a - n);
            const v = r >= 8 ? this.A[r - 8] : this.D[r];
            this.wr(size, a, v);
          }
        }
        this.A[reg] = a;
      } else {
        let a = this.ea_addr(mode, reg, size);
        for (let i = 0; i < 16; i++) {
          if (mask & (1 << i)) {
            const v = i >= 8 ? this.A[i - 8] : this.D[i];
            this.wr(size, a, v);
            a += n;
          }
        }
      }
    } else {
      let a = mode === 3 ? this.A[reg] : this.ea_addr(mode, reg, size);
      for (let i = 0; i < 16; i++) {
        if (mask & (1 << i)) {
          let v = this.rd(size, a);
          if (size === 1 && v & 0x8000) v = M32(v | 0xffff0000);
          if (i >= 8) this.A[i - 8] = M32(v);
          else this.D[i] = M32(v);
          a = M32(a + n);
        }
      }
      if (mode === 3) this.A[reg] = a;
    }
  }
  op_move_to_sr(mode, reg) { const [v] = this.read_ea(mode, reg, 1); this.set_sr(v); }
  op_move_to_ccr(mode, reg) { const [v] = this.read_ea(mode, reg, 1); this.set_ccr(v); }
  op_move_from_sr(mode, reg) { this.write_ea(mode, reg, 1, this.get_sr()); }
  op_tas(mode, reg) {
    const [v, a] = this.read_ea(mode, reg, 0);
    this.flags_logic(v, 0);
    this.write_ea(mode, reg, 0, v | 0x80, a);
  }
  op_nbcd(mode, reg) {
    const [v, a] = this.read_ea(mode, reg, 0);
    const r = this.bcd_sub(0, v);
    this.write_ea(mode, reg, 0, r, a);
  }
  op_clr(sz, mode, reg) {
    this.write_ea(mode, reg, sz, 0);
    this.N = this.V = this.C = 0;
    this.Z = 1;
  }
  op_neg(sz, mode, reg, x) {
    const [v, a] = this.read_ea(mode, reg, sz);
    const r = this.sub(0, v, sz, x ? this.X : 0, true, !!x);
    this.write_ea(mode, reg, sz, r, a);
  }
  op_not(sz, mode, reg) {
    const [v, a] = this.read_ea(mode, reg, sz);
    const r = msk(~v, sz);
    this.write_ea(mode, reg, sz, r, a);
    this.flags_logic(r, sz);
  }
  op_tst(sz, mode, reg) {
    const [v] = this.read_ea(mode, reg, sz);
    this.flags_logic(v, sz);
  }
  op_movep(op) {
    const dr = (op >> 9) & 7;
    const ar = op & 7;
    let d = this.fetch16();
    if (d & 0x8000) d -= 0x10000;
    const a = M32(this.A[ar] + d);
    const opm = (op >> 6) & 7;
    if (opm === 4) {
      const v = (this.read8(a) << 8) | this.read8(a + 2);
      this.D[dr] = M32((this.D[dr] & 0xffff0000) | v);
    } else if (opm === 5) {
      let v = 0;
      for (let i = 0; i < 4; i++) v = M32(v * 256 + this.read8(a + i * 2));
      this.D[dr] = v;
    } else if (opm === 6) {
      const v = this.D[dr];
      this.write8(a, v >>> 8);
      this.write8(a + 2, v);
    } else {
      const v = this.D[dr];
      for (let i = 0; i < 4; i++) this.write8(a + i * 2, v >>> (24 - 8 * i));
    }
  }
  op_bit(typ, srcKind, srcReg, mode, reg) {
    let n = srcKind === 'i' ? this.fetch16() & 0xff : this.D[srcReg];
    if (mode === 0) {
      n &= 31;
      let v = this.D[reg];
      const bit = M32(1 << n);
      this.Z = v & bit ? 0 : 1;
      if (typ === 1) v ^= bit;
      else if (typ === 2) v &= ~bit;
      else if (typ === 3) v |= bit;
      this.D[reg] = M32(v);
    } else {
      n &= 7;
      if (mode === 7 && reg === 4) {
        const v = this.fetch16() & 0xff;
        this.Z = v & (1 << n) ? 0 : 1;
        return;
      }
      const a = this.ea_addr(mode, reg, 0);
      let v = this.read8(a);
      this.Z = v & (1 << n) ? 0 : 1;
      if (typ) {
        if (typ === 1) v ^= 1 << n;
        else if (typ === 2) v &= ~(1 << n);
        else v |= 1 << n;
        this.write8(a, v);
      }
    }
  }
  op_imm_sr(top, size) {
    const v = this.fetch16();
    const cur = size ? this.get_sr() : this.get_sr() & 0xff;
    let r;
    if (top === 0) r = cur | v;
    else if (top === 2) r = cur & v;
    else if (top === 10) r = cur ^ v;
    else return;
    if (size) this.set_sr(r);
    else this.set_ccr(r & 0xff);
  }
  op_imm(top, size, mode, reg) {
    const imm = size === 2 ? this.fetch32() : this.fetch16() & MASK[size];
    const [v, a] = this.read_ea(mode, reg, size);
    let r;
    if (top === 0) { r = msk(v | imm, size); this.flags_logic(r, size); }
    else if (top === 2) { r = msk(v & imm, size); this.flags_logic(r, size); }
    else if (top === 10) { r = msk(v ^ imm, size); this.flags_logic(r, size); }
    else if (top === 4) r = this.sub(v, imm, size);
    else if (top === 6) r = this.add(v, imm, size);
    else { this.sub(v, imm, size, 0, false); return; }
    this.write_ea(mode, reg, size, r, a);
  }
  op_adda(hi, size, mode, reg, dr) {
    let [v] = this.read_ea(mode, reg, size);
    if (size === 1 && v & 0x8000) v = M32(v | 0xffff0000);
    if (hi === 0xd) this.A[dr] = M32(this.A[dr] + v);
    else if (hi === 9) this.A[dr] = M32(this.A[dr] - v);
    else this.sub(this.A[dr], M32(v), 2, 0, false);
  }
  op_muldiv(hi, opm, mode, reg, dr) {
    let [v] = this.read_ea(mode, reg, 1);
    if (hi === 0xc) {
      let a = this.D[dr] & 0xffff;
      if (opm === 7) {
        if (a & 0x8000) a -= 0x10000;
        if (v & 0x8000) v -= 0x10000;
      }
      const r = M32(a * v);
      this.D[dr] = r;
      this.flags_logic(r, 2);
    } else {
      if (v === 0) { this.exception(5); return; }
      let a = this.D[dr];
      let q, rem;
      if (opm === 7) {
        if (a >= 0x80000000) a -= 0x100000000;
        if (v & 0x8000) v -= 0x10000;
        q = Math.floor(Math.abs(a) / Math.abs(v));
        if ((a < 0) !== (v < 0)) q = -q;
        rem = Math.abs(a) % Math.abs(v);
        if (a < 0) rem = -rem;
        if (q > 32767 || q < -32768) { this.V = 1; return; }
      } else {
        q = Math.floor(a / v);
        rem = a % v;
        if (q > 0xffff) { this.V = 1; return; }
      }
      q &= 0xffff;
      rem &= 0xffff;
      this.D[dr] = M32(rem * 0x10000 + q);
      this.N = q & 0x8000 ? 1 : 0;
      this.Z = q === 0 ? 1 : 0;
      this.V = this.C = 0;
    }
  }
  op_exg(op) {
    const rx = (op >> 9) & 7;
    const ry = op & 7;
    const opm = (op >> 3) & 0x1f;
    let t;
    if (opm === 8) { t = this.D[rx]; this.D[rx] = this.D[ry]; this.D[ry] = t; }
    else if (opm === 9) { t = this.A[rx]; this.A[rx] = this.A[ry]; this.A[ry] = t; }
    else { t = this.D[rx]; this.D[rx] = this.A[ry]; this.A[ry] = t; }
  }
  bcd_add(a, b) {
    const x = this.X;
    let lo = (a & 15) + (b & 15) + x;
    let hi = (a >> 4) + (b >> 4);
    if (lo > 9) { lo -= 10; hi += 1; }
    let c = 0;
    if (hi > 9) { hi -= 10; c = 1; }
    const r = ((hi << 4) | lo) & 0xff;
    this.C = this.X = c;
    if (r) this.Z = 0;
    return r;
  }
  bcd_sub(a, b) {
    const x = this.X;
    let lo = (a & 15) - (b & 15) - x;
    let hi = (a >> 4) - (b >> 4);
    if (lo < 0) { lo += 10; hi -= 1; }
    let c = 0;
    if (hi < 0) { hi += 10; c = 1; }
    // Python : ((hi << 4) | lo) & 0xff avec des entiers signés ; même résultat en JS (32 bits signés)
    const r = ((hi << 4) | lo) & 0xff;
    this.C = this.X = c;
    if (r) this.Z = 0;
    return r;
  }
  op_bcd(hi, mode, reg, dr) {
    if (mode === 0) {
      const a = this.D[dr] & 0xff;
      const b = this.D[reg] & 0xff;
      const r = hi === 0xc ? this.bcd_add(a, b) : this.bcd_sub(a, b);
      this.D[dr] = M32((this.D[dr] & ~0xff) | r);
    } else {
      this.A[reg] = M32(this.A[reg] - (reg === 7 ? 2 : 1));
      const b = this.read8(this.A[reg]);
      this.A[dr] = M32(this.A[dr] - (dr === 7 ? 2 : 1));
      const a = this.read8(this.A[dr]);
      const r = hi === 0xc ? this.bcd_add(a, b) : this.bcd_sub(a, b);
      this.write8(this.A[dr], r);
    }
  }
  op_addx(hi, size, mode, reg, dr) {
    if (mode === 0) {
      const a = msk(this.D[dr], size);
      const b = msk(this.D[reg], size);
      const r = hi === 0xd ? this.add(a, b, size, this.X, true) : this.sub(a, b, size, this.X, true, true);
      this.write_ea(0, dr, size, r);
    } else {
      const n = NB[size];
      this.A[reg] = M32(this.A[reg] - n);
      const b = this.rd(size, this.A[reg]);
      this.A[dr] = M32(this.A[dr] - n);
      const a = this.rd(size, this.A[dr]);
      const r = hi === 0xd ? this.add(a, b, size, this.X, true) : this.sub(a, b, size, this.X, true, true);
      this.wr(size, this.A[dr], r);
    }
  }
  op_cmpm(size, ry, rx) {
    const a1 = this.ea_addr(3, ry, size);
    const s = this.rd(size, a1);
    const a2 = this.ea_addr(3, rx, size);
    const d = this.rd(size, a2);
    this.sub(d, s, size, 0, false);
  }
  op_arith(hi, size, todst, mode, reg, dr) {
    const m = MASK[size];
    let r;
    if (!todst) {
      const [v] = this.read_ea(mode, reg, size);
      const d = msk(this.D[dr], size);
      if (hi === 8) { r = msk(d | v, size); this.flags_logic(r, size); }
      else if (hi === 0xc) { r = msk(d & v, size); this.flags_logic(r, size); }
      else if (hi === 0xd) r = this.add(d, v, size);
      else if (hi === 9) r = this.sub(d, v, size);
      else { this.sub(d, v, size, 0, false); return; }
      this.D[dr] = size === 2 ? M32(r) : M32((this.D[dr] & ~m) | r);
    } else {
      const s = msk(this.D[dr], size);
      const [v, a] = this.read_ea(mode, reg, size);
      if (hi === 8) { r = msk(v | s, size); this.flags_logic(r, size); }
      else if (hi === 0xc) { r = msk(v & s, size); this.flags_logic(r, size); }
      else if (hi === 0xb) { r = msk(v ^ s, size); this.flags_logic(r, size); }
      else if (hi === 0xd) r = this.add(v, s, size);
      else r = this.sub(v, s, size);
      this.write_ea(mode, reg, size, r, a);
    }
  }
  shift(typ, left, size, v, cnt) {
    const sb = MSB[size];
    this.V = 0;
    if (cnt === 0) {
      this.C = typ === 2 ? this.X : 0;
      this.flags_nz(v, size);
      return v;
    }
    let r, c;
    if (typ === 0 || typ === 1) {
      if (left) {
        c = 0;
        let vv = v;
        for (let i = 0; i < cnt; i++) {
          c = vv & sb ? 1 : 0;
          vv = msk(vv * 2, size);
        }
        if (typ === 0) {
          let tmp = v, ov = 0;
          for (let i = 0; i < cnt; i++) {
            const nb = msk(tmp * 2, size);
            if ((nb & sb) !== (tmp & sb)) ov = 1;
            tmp = nb;
          }
          this.V = ov;
        }
        r = vv;
      } else {
        r = v;
        c = 0;
        for (let i = 0; i < cnt; i++) {
          c = r & 1;
          if (typ === 0) r = msk((r >>> 1) | (r & sb), size);
          else r = r >>> 1;
        }
      }
      this.C = this.X = c;
    } else if (typ === 3) {
      r = v;
      c = 0;
      for (let i = 0; i < cnt; i++) {
        if (left) {
          c = r & sb ? 1 : 0;
          r = msk(r * 2 + c, size);
        } else {
          c = r & 1;
          r = msk((r >>> 1) | (c ? sb : 0), size);
        }
      }
      this.C = c;
    } else {
      r = v;
      let x = this.X;
      for (let i = 0; i < cnt; i++) {
        if (left) {
          c = r & sb ? 1 : 0;
          r = msk(r * 2 + x, size);
        } else {
          c = r & 1;
          r = msk((r >>> 1) | (x ? sb : 0), size);
        }
        x = c;
      }
      this.X = this.C = x;
    }
    this.flags_nz(r, size);
    return r;
  }
  flags_nz(v, size) {
    this.N = v & MSB[size] ? 1 : 0;
    this.Z = v === 0 ? 1 : 0;
  }
  op_shift(typ, left, size, cnt, isreg, reg) {
    cnt = isreg ? this.D[cnt] & 63 : cnt || 8;
    const m = MASK[size];
    const v = msk(this.D[reg], size);
    const r = this.shift(typ, left, size, v, cnt);
    this.D[reg] = size === 2 ? M32(r) : M32((this.D[reg] & ~m) | r);
  }
  op_shift_mem(typ, left, mode, reg) {
    const a = this.ea_addr(mode, reg, 1);
    const v = this.read16(a);
    const r = this.shift(typ, left, 1, v, 1);
    this.write16(a, r);
  }

  // -------- boucle --------
  run_frame(n = 13000) {
    const vdp = this.vdp, table = this.table, rom = this.rom;
    vdp.vblank = false;
    for (let i = 0; i < n; i++) {
      if (this.stopped) break;
      const pc = this.pc;
      const op = pc < 0x400000 ? (rom[pc] << 8) | rom[pc + 1] : this.read16(pc);
      this.pc = (pc + 2) & 0xffffff;
      table[op](this);
    }
    vdp.vblank = true;
    this.vint_pending = true;
    if (vdp.reg[1] & 0x20 && this.IPL < 6) {
      this.vint_pending = false;
      this.exception(30, 6);
    }
    for (let i = 0; i < 3000; i++) {
      if (this.stopped) {
        if (vdp.reg[1] & 0x20 && this.IPL < 6 && this.vint_pending) {
          this.vint_pending = false;
          this.exception(30, 6);
          continue;
        }
        break;
      }
      const pc = this.pc;
      const op = pc < 0x400000 ? (rom[pc] << 8) | rom[pc + 1] : this.read16(pc);
      this.pc = (pc + 2) & 0xffffff;
      table[op](this);
    }
    this.stopped = false;
  }
  frames(n, pad = 0) {
    this.pad = pad;
    for (let i = 0; i < n; i++) this.run_frame();
    this.pad = 0;
  }
}
export const BTN = { U: 0x80, D: 0x40, L: 0x20, R: 0x10, B: 0x08, C: 0x04, A: 0x02, S: 0x01 };

// ============================================================================ capture (capture.py)
// Fait tourner la ROM japonaise (sans image ni son) et lit le portrait, sa palette et le logo.
// Découpé en étapes pour laisser respirer la page (barre de progression).
export async function capturer(rom, cap, logo, progres = () => {}) {
  const m = new MD(rom.subarray(0, 0x40000));
  const total = cap.trames_avant_start + cap.trames_start + cap.trames_apres;
  let faites = 0;
  const avancer = async (n, pad) => {
    m.pad = pad;
    for (let i = 0; i < n; i++) {
      m.run_frame();
      faites++;
      if (faites % 30 === 0) { progres(faites / total); await new Promise((r) => setTimeout(r, 0)); }
    }
    m.pad = 0;
  };
  await avancer(cap.trames_avant_start, 0);
  await avancer(cap.trames_start, BTN.S);
  await avancer(cap.trames_apres, 0);
  const v = m.vdp.vram;
  const tuiles = v.slice(cap.portrait_vram, cap.portrait_vram + cap.portrait_octets);
  const pal = new Uint8Array(32);
  for (let i = 0; i < 16; i++) {
    const c = m.vdp.cram[16 * cap.palette_cram_ligne + i];
    pal[2 * i] = c >> 8;
    pal[2 * i + 1] = c & 0xff;
  }
  let lg = null;
  if (logo) {
    lg = Array.from({ length: 56 }, () => new Array(80).fill(0));
    for (let ty = 0; ty < 7; ty++) {
      for (let tx = 0; tx < 10; tx++) {
        const a = cap.logo_vram[ty][tx];
        for (let y = 0; y < 8; y++) {
          for (let x = 0; x < 8; x++) {
            const b = v[a + y * 4 + (x >> 1)];
            lg[ty * 8 + y][tx * 8 + x] = x % 2 === 0 ? b >> 4 : b & 15;
          }
        }
      }
    }
  }
  progres(1);
  return { tuiles, pal, lg };
}

// ============================================================================ logo (menu.logo_tiles)
// Tuiles du rectangle du logo : le modèle (logo_base) où chaque point du logo de la ROM du
// joueur prend sa couleur (logo_points, logo_couleurs).
export function tuilesLogo(cap, lg) {
  const base = hex(cap.logo_base);
  const L = cap.logo_rect_largeur_pixels;
  const nTx = L / 8;
  const nTiles = base.length / 32;
  const H = (nTiles / nTx) * 8;
  // tuiles -> pixels
  const pix = Array.from({ length: H }, () => new Array(L).fill(0));
  for (let t = 0; t < nTiles; t++) {
    const ty = Math.floor(t / nTx), tx = t % nTx;
    for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
      const b = base[t * 32 + y * 4 + (x >> 1)];
      pix[ty * 8 + y][tx * 8 + x] = x % 2 === 0 ? b >> 4 : b & 15;
    }
  }
  for (const [i, y, x] of cap.logo_points) {
    const c = lg[y][x];
    if (c >= 1 && c <= 4) pix[Math.floor(i / L)][i % L] = cap.logo_couleurs[String(c)];
  }
  // pixels -> tuiles
  const out = new Uint8Array(base.length);
  for (let t = 0; t < nTiles; t++) {
    const ty = Math.floor(t / nTx), tx = t % nTx;
    for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x += 2) {
      out[t * 32 + y * 4 + (x >> 1)] = (pix[ty * 8 + y][tx * 8 + x] << 4) | pix[ty * 8 + y][tx * 8 + x + 1];
    }
  }
  return out;
}

// ============================================================================ assemblage (assembler.py)
export const SIGNATURE = 'PHANTASY STAR II AVENTURES TEXTUELLES (FR)';
export const HEROS = { Amia: 'Amia', Shilka: 'Shilka', Kinds: 'Kains', Anne: 'Anne', Huey: 'Huey', Eusis: 'Yushis', Rudger: 'Rudger', Nei: 'Nei' };

function hex(s) {
  const b = new Uint8Array(s.length / 2);
  for (let i = 0; i < b.length; i++) b[i] = parseInt(s.substr(2 * i, 2), 16);
  return b;
}
const TABLE_CRC = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1;
  TABLE_CRC[i] = c >>> 0;
}
export function crc32(u8) {
  let c = 0xFFFFFFFF;
  for (let i = 0; i < u8.length; i++) c = TABLE_CRC[(c ^ u8[i]) & 0xFF] ^ (c >>> 8);
  return (~c >>> 0).toString(16).toUpperCase().padStart(8, '0');
}

// 'fr' (la ROM menu), ['jp', aventure, octets] (ROM japonaise reconnue) ou null
export function identifier(data, rec) {
  const sig = String.fromCharCode(...data.subarray(0x120, 0x120 + SIGNATURE.length));
  if (sig === SIGNATURE) return { type: 'fr' };
  const crcs = Object.fromEntries(Object.entries(rec.jeux).map(([g, v]) => [v, g]));
  for (const d of [data, data.subarray(512)]) {
    const g = crcs[crc32(d)];
    if (g) return { type: 'jp', aventure: g, octets: d };
  }
  return null;
}
function appliquer(rom, ops, src) {
  for (const op of ops) {
    if (op[1] === 'c') rom.set(src.subarray(op[2], op[2] + op[3]), op[0]);
    else rom.set(hex(op[2]), op[0]);
  }
}
export function somme(rom) {
  let cs = 0;
  for (let i = 0x200; i < rom.length; i += 2) cs = (cs + ((rom[i] << 8) | rom[i + 1])) & 0xFFFF;
  rom[0x18E] = cs >> 8;
  rom[0x18F] = cs & 0xff;
}
// ajoute l'aventure g (ROM japonaise src) à la ROM menu rom (Uint8Array, modifiée sur place)
export async function ajouter(rom, g, src, rec, progres) {
  appliquer(rom, rec.regions.moteur, src);
  appliquer(rom, rec.regions[g], src);
  const cap = rec.capture;
  const { tuiles, pal, lg } = await capturer(src, cap, !cap.logo_sauf.includes(g), progres);
  rom.set(tuiles, rec.regions['portrait:' + g][0][0]);
  rom.set(pal, rec.regions['palette:' + g][0][0]);
  if (lg) rom.set(tuilesLogo(cap, lg), rec.logo[0]);
  rom[rec.mpres + rec.ordre.indexOf(g)] = 1;
}
export function presentes(rom, rec) {
  return rec.ordre.filter((g, i) => rom[rec.mpres + i]);
}
