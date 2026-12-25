SECTIONS {
  . = 0x1800;
  .text : { *(.text.bios_buram) *(.text*) *(.rodata*) *(.data*) }
  _text_end = .;
  /* RAM libre du BIOS sub : 0x5400-0x5E80 (en mode 1, la cartouche protege
     en ecriture tout ce qui est sous 0x5400). Contexte : 0x5400-0x547F. */
  . = 0x5400;
  buram_ctx = .;
  . = 0x5480;
  .bss (NOLOAD) : { *(.bss*) *(COMMON) }
  _bss_end = .;
  ASSERT(_bss_end <= 0x5500, "bss du BIOS buram trop grand (V commence en 0x5500)")
  ASSERT(_text_end <= 0x5000, "code buram trop grand")
}
