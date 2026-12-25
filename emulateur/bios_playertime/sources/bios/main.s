| ===========================================================================
|  BIOS Mega CD Player Time - partie MAIN (68000 de la Mega Drive, 0x000000)
|  Demarre directement le jeu du CD, sans menu ni ecran de licence.
|  Ecrit de zero a partir de la documentation publique.
| ===========================================================================

        .equ GA_RESET,  0xA12001
        .equ GA_IFL2,   0xA12000
        .equ GA_WP,     0xA12002
        .equ GA_MEM,    0xA12003
        .equ GA_HINT,   0xA12006
        .equ GA_MFLAG,  0xA1200E
        .equ GA_SFLAG,  0xA1200F
        .equ GA_CMD,    0xA12010
        .equ VDP_DATA,  0xC00000
        .equ VDP_CTRL,  0xC00004
        .equ JUMPTBL,   0xFFFD00
        .equ DBG,       0xFFFDF0

        .text
        .org 0x0000
        .long 0xFFFFFD00, main_reset
        .long exc_main                    | 2 erreur de bus
        .long 0xFFFFFD7E                  | 3 adresse
        .long 0xFFFFFD7E                  | 4 illegale
        .long 0xFFFFFD84                  | 5 division
        .long 0xFFFFFD78                  | 6 CHK
        .long 0xFFFFFD8A                  | 7 TRAPV
        .long 0xFFFFFD9C                  | 8 privilege
        .long 0xFFFFFDA2                  | 9 trace
        .long 0xFFFFFD90                  | 10 ligne A
        .long 0xFFFFFD96                  | 11 ligne F
        .rept 12
        .long exc_main
        .endr
        .long rte_main                    | 24 parasite
        .long rte_main                    | 25 niv 1
        .long 0xFFFFFD12                  | 26 niv 2 (port externe)
        .long rte_main                    | 27 niv 3
        .long 0xFFFFFD0C                  | 28 niv 4 (HINT)
        .long rte_main                    | 29 niv 5
        .long 0xFFFFFD06                  | 30 niv 6 (VINT)
        .long rte_main                    | 31 niv 7
        .long 0xFFFFFD18, 0xFFFFFD1E, 0xFFFFFD24, 0xFFFFFD2A
        .long 0xFFFFFD30, 0xFFFFFD36, 0xFFFFFD3C, 0xFFFFFD42
        .long 0xFFFFFD48, 0xFFFFFD4E, 0xFFFFFD54, 0xFFFFFD5A
        .long 0xFFFFFD60, 0xFFFFFD66, 0xFFFFFD6C, 0xFFFFFD72
        .rept 16
        .long exc_main
        .endr

        .org 0x0100
        .ascii "SEGA MEGA DRIVE "                       | 0x100 (TMSS)
        .ascii "PLAYER TIME 2026"                       | 0x110
        .ascii "MEGA-CD BOOT ROM  PLAYER TIME   "       | 0x120
        .ascii "                "
        .ascii "MEGA-CD BOOT ROM  PLAYER TIME   "       | 0x150
        .ascii "                "
        | Numéro de série : les 5e et 6e chiffres ("02") disent aux cartouches Mega CD (mode 1, ex. Pier
        | Solar) où trouver le programme du 2e 68000 compressé en Kosinski : 0x16000 dans ce BIOS.
        .ascii "BR PT-002-0.11  "                       | 0x180
        .word  0
        .ascii "J               "                       | 0x190
        .long  0, 0x1FFFF, 0xFF0000, 0xFFFFFF           | 0x1A0
        .org 0x01F0
        .ascii "JUE             "

| ---------------------------------------------------------------------------
|  Table des appels du BIOS principal (0x280 - 0x3A0) : 4 octets par entree
| ---------------------------------------------------------------------------
        .org 0x0280
        .macro  J lbl
        bra.w   \lbl
        .endm
        .macro  U n
        bra.w   unimpl_\n
        .endm
        J  main_reset           | 280 ENTRY
        J  main_reset           | 284 RESET
        U  288
        U  28C
        J  vblank_default       | 290 gestionnaire VBLANK
        J  set_hblank           | 294
        J  read_joypad          | 298
        U  29C
        J  clear_vram           | 2A0
        U  2A4
        J  clear_vsram          | 2A8
        J  load_def_vdp         | 2AC
        J  load_vdp_regs        | 2B0
        U  2B4
        U  2B8
        U  2BC
        U  2C0
        U  2C4
        U  2C8
        U  2CC
        U  2D0
        U  2D4
        J  disp_enable          | 2D8
        J  disp_disable         | 2DC
        U  2E0
        U  2E4
        U  2E8
        U  2EC
        U  2F0
        U  2F4
        U  2F8
        U  2FC
        U  300
        J  vblank_wait          | 304
        J  vblank_wait          | 308
        U  30C
        U  310
        J  set_hblank           | 314
        J  disable_hblank       | 318
        U  31C
        U  320
        U  324
        U  328
        U  32C
        U  330
        U  334
        U  338
        U  33C
        U  340
        U  344
        U  348
        U  34C
        U  350
        U  354
        U  358
        U  35C
        J  trigger_ifl2         | 360
        J  sega_logo            | 364 ecran de licence : rien (demarrage direct)
        J  set_vblank           | 368
        U  36C
        U  370
        U  374
        U  378
        U  37C
        U  380
        U  384
        U  388
        U  38C
        U  390
        U  394
        U  398
        U  39C
        U  3A0

        .ascii "PLAYER TIME MEGA-CD BIOS (MAIN) v0.1 - ecrit par Claude pour Nicolas"
        .align 2

        .irp n,288,28C,29C,2A4,2B4,2B8,2BC,2C0,2C4,2C8,2CC,2D0,2D4,2E0,2E4,2E8,2EC,2F0,2F4,2F8,2FC,300,30C,310,31C,320,324,328,32C,330,334,338,33C,340,344,348,34C,350,354,358,35C,36C,370,374,378,37C,380,384,388,38C,390,394,398,39C,3A0
unimpl_\n:
        move.w  #0x\n,DBG
        addq.w  #1,DBG+2
        rts
        .endr

exc_main:
        move.w  #0xEEEE,DBG+4
        bra.s   .
rte_main:
        rte

| ---------------------------------------------------------------------------
|  Demarrage
| ---------------------------------------------------------------------------
main_reset:
        move.w  #0x2700,sr
        move.b  0xA10001,d0               | TMSS
        andi.b  #0x0F,d0
        beq.s   1f
        move.l  #0x53454741,0xA14000
1:      move.w  #0x100,0xA11100           | Z80 : bus demande
        move.w  #0x000,0xA11200           |       en reset
        lea     0xFF0000,a0               | effacer la RAM
        move.w  #0x3FFF,d0
2:      clr.l   (a0)+
        dbf     d0,2b
        lea     0xFFFD00,sp
        bsr     init_jumptable
        moveq   #0x40,d0                  | ports manette 1, 2 et ext. : TH en sortie, TH = 1
        move.b  d0,0xA10009               | (les jeux lisent ensuite les manettes eux-memes)
        move.b  d0,0xA1000B
        move.b  d0,0xA1000D
        move.b  d0,0xA10003
        move.b  d0,0xA10005
        bsr     load_def_vdp
        bsr     clear_vram
        bsr     clear_vsram
        bsr     clear_cram
        move.w  #0xFD0C,GA_HINT

        | charger le BIOS SUB dans la PRG-RAM
        move.b  #0x02,GA_RESET            | SUB en reset + bus demande
3:      btst    #1,GA_RESET
        beq.s   3b
        clr.b   GA_WP
        clr.b   GA_MEM                    | banque 0
        lea     sub_image,a0
        lea     0x020000,a1
        move.w  #(0x6000/4)-1,d0
4:      move.l  (a0)+,(a1)+
        dbf     d0,4b
        moveq   #7,d0                     | pas de module en 0x6000 : démarrage par le disque
41:     clr.l   (a1)+
        dbf     d0,41b
        clr.b   GA_MFLAG
        lea     GA_CMD,a0
        moveq   #7,d0
5:      clr.w   (a0)+
        dbf     d0,5b
        move.b  #0x01,GA_RESET            | SUB en marche

        | attendre que le SUB ait lu l'IP et le SP sur le disque
6:      move.b  GA_SFLAG,d0
        cmpi.b  #0xEE,d0
        beq     no_disc
        cmpi.b  #0xA5,d0
        bne.s   6b

        | copier l'IP (de 0x200 jusqu'a la fin de l'IP donnee par l'en-tete : debut $30 + taille $34)
        | vers 0xFF0000. Au moins 0x200-0xFFF ; l'IP americain de Popful Mail va jusqu'a 0x17FF.
        move.b  #0x03,GA_RESET            | bus du SUB demande
7:      btst    #1,GA_RESET
        beq.s   7b
        move.b  #0x40,GA_MEM              | banque 1 (0x20000 cote SUB)
        move.l  0x020030,d0
        add.l   0x020034,d0
        subi.l  #0x200,d0                 | octets a copier depuis 0x200
        cmpi.l  #0xE00,d0
        bhs.s   1f
        move.l  #0xE00,d0
1:      cmpi.l  #0x7E00,d0                | 16 secteurs lus au plus
        bls.s   2f
        move.l  #0x7E00,d0
2:      addq.l  #3,d0
        lsr.l   #2,d0
        subq.w  #1,d0
        lea     0x020200,a0
        lea     0xFF0000,a1
8:      move.l  (a0)+,(a1)+
        dbf     d0,8b
        clr.b   GA_MEM                    | banque 0
        move.b  #0x01,GA_RESET
        move.b  #0x5A,GA_MFLAG
9:      cmpi.b  #0xA5,GA_SFLAG
        beq.s   9b
        clr.b   GA_MFLAG

        | Z80 : petit programme "di / halt", puis en marche (bus libere)
        move.b  #0xF3,0xA00000
        move.b  #0x76,0xA00001
        move.w  #0x100,0xA11200           | fin du reset Z80
        move.w  #0x000,0xA11100           | bus rendu

        move.w  #0x8164,VDP_CTRL          | ecran actif, VINT
        move.w  #0x2700,sr
        jmp     0xFF0000

no_disc:
        move.w  #0x8144,VDP_CTRL
        move.l  #0xC0000000,VDP_CTRL      | fond rouge sombre = pas de disque
        move.w  #0x0004,VDP_DATA
        bra.s   .

| table de sauts en RAM (0xFFFD00) : jmp xxxxxxxx (6 octets)
init_jumptable:
        lea     JUMPTBL,a0
        lea     jt_targets,a1
        moveq   #(jt_end-jt_targets)/4-1,d0
1:      move.w  #0x4EF9,(a0)+
        move.l  (a1)+,(a0)+
        dbf     d0,1b
        rts
jt_targets:
        .long main_reset                  | FD00 _RESET
        .long vblank_default              | FD06 _MLEVEL6
        .long rte_main                    | FD0C _MLEVEL4
        .long rte_main                    | FD12 _MLEVEL2
        .rept 16
        .long rte_main                    | FD18.. TRAP 0-15
        .endr
        .long rte_main                    | FD78 CHK
        .long exc_main                    | FD7E adresse/illegale
        .long exc_main                    | FD84 division
        .long rte_main                    | FD8A TRAPV
        .long exc_main                    | FD90 ligne A
        .long exc_main                    | FD96 ligne F
        .long exc_main                    | FD9C privilege
        .long rte_main                    | FDA2 trace
        .long rts_main                    | FDA8 VBLANK utilisateur
        .long mburam                      | FDAE _MBURAM (cartouche de sauvegarde)
jt_end:

rts_main:
        rts

| _MBURAM : pas de cartouche de sauvegarde pour l'instant
mburam:
        ori.b   #1,ccr
        rts

| ---------------------------------------------------------------- routines
vblank_default:
        bset    #0,GA_IFL2
        movem.l d0-d7/a0-a6,-(sp)
        addq.b  #1,0xFFFE27               | compteur des VBLANK
        bsr     read_joypad               | manettes lues a chaque image ($FFFE20-$FFFE23)
        jsr     0xFFFDA8
        movem.l (sp)+,d0-d7/a0-a6
        rte

set_hblank:
        move.l  a1,0xFFFD0E
        move.w  #0xFD0C,GA_HINT
        rts
disable_hblank:
        move.w  #0x8004,VDP_CTRL
        rts
set_vblank:
        move.l  a1,0xFFFD08
        rts
trigger_ifl2:
        bset    #0,GA_IFL2
        rts
sega_logo:
        move.w  #0x2000,sr                | interruptions permises au retour (Popful Mail attend
        rts                               | son VBLANK sans jamais baisser le masque lui-meme)
vblank_wait:
        move.w  VDP_CTRL,d0
        btst    #3,d0
        bne.s   vblank_wait
1:      move.w  VDP_CTRL,d0
        btst    #3,d0
        beq.s   1b
        rts
disp_enable:
        move.w  #0x8164,VDP_CTRL
        rts
disp_disable:
        move.w  #0x8124,VDP_CTRL
        rts
| _READ_JOYPAD ($298) : manettes 3 boutons des ports 1 et 2 (doc. publique megadev,
| licence MIT) : $FFFE20 tenu, $FFFE21 appuye a cette image (S A C B D G B H, bits 7..0),
| $FFFE22-$FFFE23 pareil pour le port 2.
read_joypad:
        movem.l d0-d1/a0-a1,-(sp)
        lea     0xA10003,a0
        lea     0xFFFE20,a1
        bsr.s   1f
        lea     0xA10005,a0
        bsr.s   1f
        movem.l (sp)+,d0-d1/a0-a1
        rts
1:      move.b  #0x40,6(a0)               | TH en sortie
        move.b  #0x40,(a0)                | TH = 1 : C B D G B H
        nop
        nop
        move.b  (a0),d1
        andi.b  #0x3F,d1
        move.b  #0x00,(a0)                | TH = 0 : S A
        nop
        nop
        move.b  (a0),d0
        andi.b  #0x30,d0
        lsl.b   #2,d0
        or.b    d1,d0
        not.b   d0                        | 1 = appuye
        move.b  #0x40,(a0)
        move.b  (a1),d1                   | ancien etat
        move.b  d0,(a1)+
        not.b   d1
        and.b   d0,d1
        move.b  d1,(a1)+                  | nouveaux appuis
        rts

load_def_vdp:
        lea     vdp_defaults,a1
load_vdp_regs:
        move.w  (a1)+,d0
        beq.s   1f
        move.w  d0,VDP_CTRL
        bra.s   load_vdp_regs
1:      rts
vdp_defaults:
        .word 0x8004, 0x8124, 0x8230, 0x8328, 0x8407, 0x855C, 0x8600, 0x8700
        .word 0x8800, 0x8900, 0x8AFF, 0x8B00, 0x8C81, 0x8D2F, 0x8E00, 0x8F02
        .word 0x9001, 0x9100, 0x9200, 0
clear_vram:
        move.w  #0x8F02,VDP_CTRL
        move.l  #0x40000000,VDP_CTRL
        move.w  #0x7FFF,d0
1:      move.w  #0,VDP_DATA
        dbf     d0,1b
        rts
clear_vsram:
        move.l  #0x40000010,VDP_CTRL
        moveq   #39,d0
1:      move.w  #0,VDP_DATA
        dbf     d0,1b
        rts
clear_cram:
        move.l  #0xC0000000,VDP_CTRL
        moveq   #63,d0
1:      move.w  #0,VDP_DATA
        dbf     d0,1b
        rts

        .align 4
sub_image:
        .incbin "sub.bin"

        | même programme, compressé (Kosinski), pour les cartouches qui se servent du Mega CD
        .org 0x16000
sub_kos:
        .incbin "sub.kos"

        .org 0x20000
