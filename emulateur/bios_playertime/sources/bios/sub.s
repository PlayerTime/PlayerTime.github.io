| ===========================================================================
|  BIOS Mega CD Player Time - partie SUB (68000 du Mega CD, PRG-RAM)
|  Ecrit de zero a partir de la documentation publique (adresses du jeu
|  d'appels officiel, registres du Gate Array, lecteur CDD, decodeur LC8951).
|  Aucune ligne du BIOS Sega n'est reprise.
| ===========================================================================

        .equ GA,        0xFF8000
        .equ GA_MEM,    GA+0x03
        .equ GA_CDCMODE,GA+0x04
        .equ GA_CDCRS0, GA+0x05
        .equ GA_CDCRS1, GA+0x07
        .equ GA_HOST,   GA+0x08
        .equ GA_MFLAG,  GA+0x0E
        .equ GA_SFLAG,  GA+0x0F
        .equ GA_STAT,   GA+0x20
        .equ GA_IMASK,  GA+0x33
        .equ GA_FADER,  GA+0x34
        .equ GA_CDDCTL, GA+0x37
        .equ GA_CDDST,  GA+0x38
        .equ GA_CDDCMD, GA+0x42

        .equ CDSTAT,    0x5E80
        .equ BOOTSTAT,  0x5EA0
        .equ USERMODE,  0x5EA6
        .equ STACKTOP,  0x5E80

        .equ USERCALL0, 0x5F28
        .equ USERCALL1, 0x5F2E
        .equ USERCALL2, 0x5F34

        .equ BOOTBUF,   0x20000          | secteurs 0-15 du disque

| ---------------------------------------------------------------- variables
        | variables en 0x5500-0x588F : en mode 1 (cartouche + Mega CD) la cartouche
        | protege en ecriture le debut de la PRG-RAM jusqu'a 0x5400 (registre
        | $FF8002 = 0x2A), comme le prevoit le BIOS d'origine. 0x5400-0x547F :
        | contexte des sauvegardes (buram), pile en dessous de 0x5E80.
        .equ V,         0x5500
        .equ vsync,     V+0x00   | b
        .equ cmdpend,   V+0x01   | b  commande CDD en attente
        .equ tocstate,  V+0x02   | b
        .equ toctrack,  V+0x03   | b
        .equ firsttrk,  V+0x04   | b
        .equ lasttrk,   V+0x05   | b
        .equ readact,   V+0x06   | b  0 rien, 1 lecture filtree, 2 lecture libre
        .equ needres,   V+0x07   | b  reprise necessaire (file pleine)
        .equ qhead,     V+0x08   | b
        .equ qtail,     V+0x09   | b
        .equ qcount,    V+0x0A   | b
        .equ musmode,   V+0x0B   | b  0 rien,1 tout,2 une fois,3 boucle
        .equ mustrk,    V+0x0C   | b
        .equ seeking,   V+0x0D   | b  attente fin de recherche
        .equ drvstat,   V+0x0E   | b  dernier etat CDD (RS0)
        .equ paused,    V+0x0F   | b
        .equ readlba,   V+0x10   | l  prochain secteur attendu
        .equ readend,   V+0x14   | l  fin (exclue) ou -1
        .equ musend,    V+0x18   | l  fin de piste (LBA) pour une fois/boucle
        .equ musstart,  V+0x1C   | l
        .equ faderv,    V+0x20   | w  volume courant (0-0x400)
        .equ fadert,    V+0x22   | w  cible
        .equ fadersp,   V+0x24   | w  pas
        .equ master,    V+0x26   | w
        .equ curlba,    V+0x28   | l  position absolue (LBA) lue dans l'etat CDD
        .equ curtrk,    V+0x2C   | b  piste courante (binaire), CDSTAT+7
        .equ tocretry,  V+0x2D   | b  attente avant de redemander la TOC (lecteur lent, BlastEm)
        .equ cmdbuf,    V+0x30   | 10 octets
        .equ rx,        V+0x40   | 10 octets etat CDD recu
        .equ leadout,   V+0x50   | l  M,S,F,0 (BCD)
        .equ dbg,       V+0x60   | zone de debogage
        .equ tocwait,   V+0x5E   | w  essais restants pour lire la TOC
        .equ queue,     V+0x100  | 8 x 8 octets
        .equ toc,       V+0x200  | 100 x 4 octets (M,S,F,type) BCD
        .equ QSIZE,     4

        .text
        .org 0x0000
| ---------------------------------------------------------------- vecteurs
vectors:
        .long STACKTOP, sub_reset
        .long 0x5F40, 0x5F40, 0x5F46, 0x5F4C, 0x5F52, 0x5F58
        .long 0x5F5E, 0x5F64, 0x5F6A, 0x5F70
        .rept 12
        .long exc_loop
        .endr
        .long exc_rte                     | 24 parasite
        .long 0x5F76, 0x5F7C, 0x5F82, 0x5F88, 0x5F8E, 0x5F94, 0x5F9A
        .long 0x5FA0, 0x5FA6, 0x5FAC, 0x5FB2, 0x5FB8, 0x5FBE, 0x5FC4, 0x5FCA
        .long 0x5FD0, 0x5FD6, 0x5FDC, 0x5FE2, 0x5FE8, 0x5FEE, 0x5FF4, 0x5FFA
        .rept 16
        .long exc_loop
        .endr

        .ascii "PLAYER TIME MEGA-CD BIOS (SUB) v0.1  - ecrit par Claude pour Nicolas"
        .align 2
        .org 0x0400
reserve_ip_patch:                         | zone laissee libre (certains IP
        .space 0x400                      | y ecrivent, ex. 0x528)

| ---------------------------------------------------------------- demarrage
sub_reset:
        move.w  #0x2700,sr
        lea     STACKTOP,sp
        lea     V,a0
        move.w  #(0x5F00-V)/4-1,d0
1:      clr.l   (a0)+
        dbf     d0,1b
        clr.b   GA_SFLAG
        lea     GA_STAT,a0
        moveq   #7,d0
2:      clr.w   (a0)+
        dbf     d0,2b
        move.w  #0x400,faderv
        move.w  #0x400,fadert
        move.w  #0x400,master
        move.w  #0x4000,GA_FADER
        move.b  #0xA0,CDSTAT              | occupe, lecture TOC
        bsr     cdc_init
        move.b  #4,GA_CDDCTL              | HOCK : dialogue avec le lecteur
        move.b  #0x34,GA_IMASK            | niv. 2, 4, 5
        move.w  #0x2000,sr

        bsr     toc_start
3:      tst.b   tocstate
        bne.s   3b

        | mode 1 : une cartouche a déjà mis son module en 0x6000 (le BIOS principal efface cette zone
        | quand il démarre un disque) : le lancer, avec ou sans disque dans le lecteur
        tst.b   0x6000
        beq.s   31f
        lea     0x6000,a1
        bsr     setjmptbl
        bra     run_module
31:
        btst    #4,CDSTAT                 | pas de disque ?
        bne     no_disc

        | lire les 16 premiers secteurs (en-tete, IP, SP)
        moveq   #0,d0
        moveq   #16,d1
        lea     BOOTBUF,a0
        bsr     read_block
        bcs     no_disc

        | copier le SP a 0x6000
        lea     BOOTBUF,a1
        move.l  0x40(a1),d0               | position du SP
        move.l  0x44(a1),d1               | taille
        cmpi.l  #0x7000,d1
        bls.s   4f
        move.l  #0x7000,d1
4:      lea     (a1,d0.l),a0
        lea     0x6000,a2
        lsr.l   #2,d1
        subq.w  #1,d1
5:      move.l  (a0)+,(a2)+
        dbf     d1,5b

        lea     0x6000,a1
        bsr     setjmptbl

        | l'IP est pret : prevenir le processeur principal
        move.b  #0xA5,GA_SFLAG
6:      cmpi.b  #0x5A,GA_MFLAG
        bne.s   6b
        clr.b   GA_SFLAG
        lea     GA_STAT,a0
        moveq   #7,d0
7:      clr.w   (a0)+
        dbf     d0,7b

run_module:
        jsr     USERCALL0
        move.w  #0x2000,sr
8:      jsr     USERCALL1
        bra.s   8b

no_disc:
        move.b  #0xEE,GA_SFLAG
        bra.s   .

exc_loop:
        bra.s   exc_loop
exc_rte:
        rte

| ---------------------------------------------------------------- _SETJMPTBL
| a1 = en-tete de module ("MAIN..."). Installe USERCALL0-3.
setjmptbl:
        movem.l d0-d1/a0/a2-a4,-(sp)
        move.l  0x18(a1),d0
        lea     (a1,d0.l),a4              | debut de la table
        move.l  a4,a2
        lea     USERCALL0,a3
        moveq   #3,d1
1:      move.w  #0x4EF9,(a3)+
        move.w  (a2)+,d0
        beq.s   2f
        lea     (a4,d0.w),a0
        move.l  a0,(a3)+
        bra.s   3f
2:      move.l  #rts_stub,(a3)+
3:      dbf     d1,1b
        movem.l (sp)+,d0-d1/a0/a2-a4
        rts
rts_stub:
        rts

| ---------------------------------------------------------------- _WAITVSYNC
waitvsync:
        clr.b   vsync
1:      tst.b   vsync
        beq.s   1b
        rts

| ---------------------------------------------------------------- niveau 2
int2:
        movem.l d0-d7/a0-a6,-(sp)
        st      vsync
        jsr     USERCALL2
        movem.l (sp)+,d0-d7/a0-a6
        rte

| ---------------------------------------------------------------- _CDBOOT
cdboot:
        andi.b  #0xFE,ccr
        rts

| ===========================================================================
|  Lecteur CDD (interruption niveau 4, 75 fois par seconde)
| ===========================================================================
int4:
        movem.l d0-d7/a0-a6,-(sp)
        | lire l'etat (10 quartets)
        lea     GA_CDDST,a0
        lea     rx,a1
        moveq   #9,d0
1:      move.b  (a0)+,d1
        andi.b  #0x0F,d1
        move.b  d1,(a1)+
        dbf     d0,1b
        move.b  rx,drvstat
        bsr     cdd_track_state
        bsr     toc_step
        bsr     music_step
        bsr     fader_step
        bsr     cdstat_update
        bsr     cdd_send
        movem.l (sp)+,d0-d7/a0-a6
        rte

| envoie la commande en attente, sinon une demande d'etat
cdd_send:
        lea     cmdbuf,a0
        tst.b   cmdpend
        bne.s   1f
        lea     cmd_status,a0
1:      clr.b   cmdpend
        moveq   #0,d1                     | somme
        moveq   #0,d2
        lea     GA_CDDCMD,a1
        moveq   #3,d3                     | 4 mots
2:      move.b  (a0)+,d0
        add.b   d0,d1
        lsl.w   #8,d0
        move.b  (a0)+,d0
        add.b   d0,d1
        move.w  d0,(a1)+
        dbf     d3,2b
        move.b  (a0)+,d0                  | quartet 8
        add.b   d0,d1
        not.b   d1
        andi.b  #0x0F,d1
        lsl.w   #8,d0
        move.b  d1,d0
        move.w  d0,(a1)                   | 0xFF804A : declenche
        rts

cmd_status:
        .byte 0,0,0,0,0,0,0,0,0,0

| prepare une commande : d0 = commande, d1 = quartets 2..8 (pas utilise ici)
| cdd_simple : d0.b = commande
cdd_simple:
        lea     cmdbuf,a0
        move.b  d0,(a0)+
        moveq   #8,d1
1:      clr.b   (a0)+
        dbf     d1,1b
        st      cmdpend
        rts

| d0.b = commande (3 lecture / 4 recherche), d1.l = LBA
cdd_msf_cmd:
        movem.l d0-d2/a0,-(sp)
        lea     cmdbuf,a0
        move.b  d0,(a0)+
        clr.b   (a0)+
        move.l  d1,d0
        bsr     lba_to_msf                | d0 = 00MMSSFF (BCD)
        move.l  d0,d1
        swap    d1                        | MM
        bsr     put_bcd
        move.w  d0,d1
        lsr.w   #8,d1                     | SS
        bsr     put_bcd
        move.b  d0,d1                     | FF
        bsr     put_bcd
        clr.b   (a0)+
        st      cmdpend
        st      seeking
        movem.l (sp)+,d0-d2/a0
        rts
put_bcd:
        move.b  d1,d2
        lsr.b   #4,d2
        andi.b  #0x0F,d2
        move.b  d2,(a0)+
        move.b  d1,d2
        andi.b  #0x0F,d2
        move.b  d2,(a0)+
        rts

| d0.b = sous-commande TOC, d1.b = piste (binaire)
cdd_toc_cmd:
        movem.l d0-d2/a0,-(sp)
        lea     cmdbuf,a0
        move.b  #2,(a0)+
        clr.b   (a0)+
        clr.b   (a0)+
        move.b  d0,(a0)+
        moveq   #0,d0
        move.b  d1,d0
        divu    #10,d0
        move.b  d0,(a0)+
        swap    d0
        move.b  d0,(a0)+
        clr.b   (a0)+
        clr.b   (a0)+
        clr.b   (a0)+
        st      cmdpend
        movem.l (sp)+,d0-d2/a0
        rts

| suit l'etat du lecteur (fin de recherche, position)
cdd_track_state:
        move.b  rx,d0
        cmpi.b  #2,d0                     | SEEK
        beq.s   9f
        tst.b   cmdpend
        bne.s   9f
        clr.b   seeking
9:      tst.b   rx+1                      | RS1 = 0 : temps absolu
        bne.s   8f
        cmpi.b  #1,rx                     | en lecture
        bne.s   8f
        lea     rx+2,a0
        bsr     rx_msf_to_lba
        move.l  d0,curlba
8:      rts

| a0 -> 6 quartets M10 M1 S10 S1 F10 F1  ->  d0.l LBA
rx_msf_to_lba:
        moveq   #0,d0
        moveq   #0,d1
        move.b  (a0)+,d1
        mulu    #10,d1
        add.b   (a0)+,d1
        mulu    #60,d1
        moveq   #0,d2
        move.b  (a0)+,d2
        mulu    #10,d2
        add.b   (a0)+,d2
        add.w   d2,d1
        mulu    #75,d1
        moveq   #0,d2
        move.b  (a0)+,d2
        andi.b  #0x07,d2                  | (RS6 bit 3 = drapeau CD-ROM)
        mulu    #10,d2
        add.b   (a0)+,d2
        add.l   d2,d1
        subi.l  #150,d1
        move.l  d1,d0
        rts

| ---------------------------------------------------------------- TOC
toc_start:
        move.b  #0xA0,CDSTAT
        move.w  #600,tocwait              | 8 s au plus (75 par seconde)
        move.b  #1,tocstate
        rts

| etats : 1 envoyer 4 ; 2 lire 4, envoyer 3 ; 3 lire 3, envoyer 5(premiere)
|         4 lire 5(n), envoyer 5(n+1) ; fin -> 0
toc_step:
        moveq   #0,d0
        move.b  tocstate,d0
        beq     9f
        tst.b   cmdpend
        bne     9f
        cmpi.b  #0x0B,rx                  | pas de disque (a n'importe quelle etape)
        beq     tocnodisc
        subq.w  #1,tocwait                | lecteur qui ne repond pas comme prevu
        beq     tocnodisc
        cmpi.b  #1,d0
        bne.s   2f
        moveq   #4,d0
        moveq   #0,d1
        bsr     cdd_toc_cmd
        move.b  #2,tocstate
        rts
2:      cmpi.b  #2,d0
        bne.s   3f
        moveq   #4,d0
        moveq   #0,d1
        cmpi.b  #4,rx+1
        bne     cdd_toc_renvoi               | renvoyer
        move.b  rx+2,d1                   | premiere piste
        mulu    #10,d1
        add.b   rx+3,d1
        move.b  d1,firsttrk
        move.b  rx+4,d1
        mulu    #10,d1
        add.b   rx+5,d1
        move.b  d1,lasttrk
        moveq   #3,d0
        moveq   #0,d1
        bsr     cdd_toc_cmd
        move.b  #3,tocstate
        rts
3:      cmpi.b  #3,d0
        bne.s   4f
        moveq   #3,d0
        moveq   #0,d1
        cmpi.b  #3,rx+1
        bne     cdd_toc_renvoi
        lea     rx+2,a0
        bsr     rx_to_bcd
        move.l  d0,leadout
        move.b  firsttrk,toctrack
        bra.s   5f
4:      | lire la piste toctrack
        moveq   #5,d0
        move.b  toctrack,d1
        cmpi.b  #5,rx+1
        bne     cdd_toc_renvoi
        moveq   #0,d2
        move.b  d1,d2
        divu    #10,d2
        swap    d2
        cmp.b   rx+8,d2                   | RS8 = chiffre des unites
        bne     cdd_toc_renvoi
        lea     rx+2,a0
        bsr     rx_to_bcd                 | d0 = MM SS FF 00
        moveq   #0,d2
        move.b  toctrack,d2
        lsl.w   #2,d2
        lea     toc-4,a1
        move.b  rx+6,d1
        andi.b  #0x08,d1                  | CD-ROM ?
        beq.s   41f
        move.b  #0xFF,d0
41:     move.l  d0,(a1,d2.w)
        addq.b  #1,toctrack
        move.b  toctrack,d1
        cmp.b   lasttrk,d1
        bhi.s   6f
5:      moveq   #5,d0
        move.b  toctrack,d1
        bsr     cdd_toc_cmd
        move.b  #4,tocstate
        rts
6:      clr.b   tocstate
        move.b  firsttrk,curtrk
        clr.b   CDSTAT                    | pret
9:      rts
| La réponse attendue n'est pas encore là : un vrai lecteur (et BlastEm) met du temps à lire la TOC,
| et chaque nouvelle demande relance sa lecture. On attend donc ~0,4 s avant de redemander
| (en attendant, cdd_send envoie une simple demande d'état). Genesis Plus GX répond tout de suite.
cdd_toc_renvoi:
        tst.b   tocretry
        beq.s   1f
        subq.b  #1,tocretry
        rts
1:      move.b  #30,tocretry
        bra     cdd_toc_cmd

tocnodisc:
        clr.b   tocstate
        move.b  #0x10,CDSTAT
        rts

| d0.l LBA -> d0.l piste qui la contient (binaire)
lba_track:
        movem.l d1-d3/a0,-(sp)
        move.l  d0,d3
        moveq   #0,d2
        move.b  firsttrk,d2
        moveq   #0,d1
        move.b  d2,d1
        lea     toc-4,a0
1:      cmp.b   lasttrk,d2
        bhi.s   8f
        move.w  d2,d0
        lsl.w   #2,d0
        move.l  (a0,d0.w),d0
        lsr.l   #8,d0
        bsr     msf_to_lba
        cmp.l   d0,d3
        blt.s   8f
        move.b  d2,d1
        addq.b  #1,d2
        bra.s   1b
8:      move.l  d1,d0
        movem.l (sp)+,d1-d3/a0
        rts

| a0 -> 6 quartets (M10 M1 S10 S1 F10 F1) -> d0 = MMSSFF00 (BCD)
rx_to_bcd:
        moveq   #0,d0
        moveq   #2,d2
1:      move.b  (a0)+,d1
        andi.b  #0x07,d1
        lsl.b   #4,d1
        or.b    (a0)+,d1
        lsl.l   #8,d0
        move.b  d1,d0
        dbf     d2,1b
        lsl.l   #8,d0
        rts

| ---------------------------------------------------------------- conversions
| d0.l LBA -> d0.l 00MMSSFF (BCD) (avec les 150 secteurs d'avance)
lba_to_msf:
        movem.l d1-d2,-(sp)
        addi.l  #150,d0
        divu    #75,d0
        move.l  d0,d1
        swap    d1                        | FF
        andi.l  #0xFFFF,d0
        divu    #60,d0
        move.l  d0,d2
        swap    d2                        | SS
        | d0.w = MM
        bsr     bin2bcd
        move.b  d0,-(sp)
        move.w  d2,d0
        bsr     bin2bcd
        move.b  d0,-(sp)
        move.w  d1,d0
        bsr     bin2bcd
        moveq   #0,d1
        move.b  d0,d1                     | FF
        moveq   #0,d0
        move.b  (sp)+,d0                  | SS
        lsl.w   #8,d0
        or.w    d1,d0
        moveq   #0,d1
        move.b  (sp)+,d1                  | MM
        swap    d1
        or.l    d1,d0
        movem.l (sp)+,d1-d2
        rts
| d0.w (0-99) -> d0.b BCD (d0.l = 000000BB)
bin2bcd:
        move.l  d1,-(sp)
        andi.l  #0xFFFF,d0
        divu    #10,d0
        move.w  d0,d1
        lsl.b   #4,d1
        swap    d0
        or.b    d1,d0
        andi.l  #0xFF,d0
        move.l  (sp)+,d1
        rts
| d0.b BCD -> d0.l binaire
| d1.l = en-tete MM SS FF mode : C=1 s'il n'est pas un vrai en-tete de secteur de données
| (minutes < 74, secondes < 60, images < 75, chiffres BCD, mode 1 ou 2)
hdr_valide:
        movem.l d0/d2,-(sp)
        move.l  d1,d2
        cmpi.b  #2,d2                     | mode
        bhi.s   8f
        lsr.l   #8,d2                     | images
        cmpi.b  #0x75,d2
        bhs.s   8f
        bsr.s   9f
        bcs.s   8f
        lsr.l   #8,d2                     | secondes
        cmpi.b  #0x60,d2
        bhs.s   8f
        bsr.s   9f
        bcs.s   8f
        lsr.l   #8,d2                     | minutes
        cmpi.b  #0x74,d2
        bhs.s   8f
        bsr.s   9f
        bcs.s   8f
        movem.l (sp)+,d0/d2
        andi.b  #0xFE,ccr
        rts
8:      movem.l (sp)+,d0/d2
        ori.b   #1,ccr
        rts
9:      move.b  d2,d0                     | chiffre des unités BCD < 10 ?
        andi.b  #0x0F,d0
        cmpi.b  #0x0A,d0
        bhs.s   1f
        andi.b  #0xFE,ccr
        rts
1:      ori.b   #1,ccr
        rts

bcd2bin:
        move.l  d1,-(sp)
        moveq   #0,d1
        move.b  d0,d1
        andi.b  #0x0F,d1
        lsr.b   #4,d0
        andi.l  #0x0F,d0
        mulu    #10,d0
        add.l   d1,d0
        move.l  (sp)+,d1
        rts
| d0.l = MMSSFFxx (BCD, en-tete) -> d0.l LBA
hdr_to_lba:
        movem.l d1-d2,-(sp)
        move.l  d0,d2
        rol.l   #8,d0
        bsr     bcd2bin
        mulu    #60,d0
        move.l  d0,d1
        move.l  d2,d0
        swap    d0
        bsr     bcd2bin
        add.l   d0,d1
        mulu    #75,d1
        move.l  d2,d0
        lsr.l   #8,d0
        bsr     bcd2bin
        add.l   d0,d1
        subi.l  #150,d1
        move.l  d1,d0
        movem.l (sp)+,d1-d2
        rts
| d0.l = 00MMSSFF -> LBA
msf_to_lba:
        lsl.l   #8,d0
        bra.s   hdr_to_lba

| ===========================================================================
|  Decodeur CDC (LC8951)
| ===========================================================================
cdc_init:
        move.b  #0x0F,GA_CDCRS0           | RESET
        clr.b   GA_CDCRS1
        move.b  #0x01,GA_CDCRS0           | IFCTRL : DECIEN | DOUTEN
        move.b  #0x22,GA_CDCRS1
        move.b  #0x0A,GA_CDCRS0           | CTRL0, CTRL1
        clr.b   GA_CDCRS1
        clr.b   GA_CDCRS1
        rts

cdc_dec_on:
        move.b  #0x0A,GA_CDCRS0
        move.b  #0x84,GA_CDCRS1           | DECEN | WRRQ
        move.b  #0xE0,GA_CDCRS1           | CTRL1 : SYIEN | SYDEN | DSCREN, comme un vrai lecteur
                                          | (BlastEm en a besoin pour trouver les secteurs ;
                                          | Genesis Plus GX n'en tient pas compte)
        rts
cdc_dec_nowrite:
        move.b  #0x0A,GA_CDCRS0
        move.b  #0x80,GA_CDCRS1           | DECEN
        rts
cdc_dec_off:
        move.b  #0x0A,GA_CDCRS0
        clr.b   GA_CDCRS1
        rts

| interruption niveau 5 : un secteur vient d'etre decode
int5:
        movem.l d0-d7/a0-a6,-(sp)
        move.b  #0x01,GA_CDCRS0
        move.b  GA_CDCRS1,d0              | IFSTAT
        btst    #5,d0
        bne     9f                        | pas de DECI
        move.b  #0x04,GA_CDCRS0
        moveq   #0,d1
        move.b  GA_CDCRS1,d1              | HEAD0..3
        lsl.l   #8,d1
        move.b  GA_CDCRS1,d1
        lsl.l   #8,d1
        move.b  GA_CDCRS1,d1
        lsl.l   #8,d1
        move.b  GA_CDCRS1,d1
        moveq   #0,d2
        move.b  GA_CDCRS1,d2              | PTL
        move.b  GA_CDCRS1,d3              | PTH
        lsl.w   #8,d3
        move.b  d2,d3                     | d3 = PT
        move.b  #0x0F,GA_CDCRS0
        move.b  GA_CDCRS1,d0              | STAT3 (acquitte)
        move.l  d1,CDSTAT+0x1C            | dernier en-tete

        move.b  readact,d0
        beq     9f
        tst.b   d1                        | mode 0 = audio / vide
        beq     9f
        bsr     hdr_valide                | en-tete illisible (lecteur encore en recherche,
        bcs     9f                        | avant la piste : BlastEm) -> ignorer ce secteur
        cmpi.b  #2,d0
        beq.s   5f                        | lecture libre : tout accepter
        move.l  d1,d0
        bsr     hdr_to_lba
        cmp.l   readlba,d0
        bne.s   6f
5:      cmpi.b  #QSIZE,qcount
        bhs.s   7f
        | ajouter a la file
        moveq   #0,d0
        move.b  qtail,d0
        lsl.w   #3,d0
        lea     queue,a0
        move.l  d1,(a0,d0.w)
        move.w  d3,4(a0,d0.w)
        move.b  qtail,d0
        addq.b  #1,d0
        andi.b  #QSIZE-1,d0
        move.b  d0,qtail
        addq.b  #1,qcount
        addq.l  #1,readlba
        move.l  readlba,d0
        cmp.l   readend,d0
        bne.s   9f
        | fin du nombre de secteurs demandes : pause
        clr.b   readact
        bsr     cdc_dec_off
        moveq   #6,d0
        bsr     cdd_simple
        bra.s   9f
6:      | secteur inattendu : plus loin que prevu -> on a rate un secteur
        blt.s   9f                        | plus tot (pre-lecture, ou pré-gap avant la piste
                                          | = LBA négatif, BlastEm) : ignorer
        tst.b   qcount
        bne.s   7f
        bsr     restart_read
        bra.s   9f
7:      | file pleine : arreter l'ecriture, reprendre plus tard
        bsr     cdc_dec_nowrite
        st      needres
9:      movem.l (sp)+,d0-d7/a0-a6
        rte

| relance la lecture a readlba (pre-lecture de 3 secteurs)
restart_read:
        movem.l d0-d1,-(sp)
        clr.b   needres
        move.l  readlba,d1
        subq.l  #3,d1
        bpl.s   1f
        moveq   #0,d1
1:      moveq   #3,d0
        bsr     cdd_msf_cmd
        bsr     cdc_dec_on
        movem.l (sp)+,d0-d1
        rts

| d0.l = LBA, d1.l = nombre (0 = sans fin) : demarre une lecture
start_read:
        move.w  sr,-(sp)
        move.w  #0x2700,sr
        clr.b   qhead
        clr.b   qtail
        clr.b   qcount
        clr.b   musmode
        move.l  d0,readlba
        tst.l   d1
        bne.s   1f
        moveq   #-1,d1
        bra.s   2f
1:      add.l   d0,d1
2:      move.l  d1,readend
        move.b  #1,readact
        bsr     restart_read
        move.w  (sp)+,sr
        rts

| lecture bloquante (pour le demarrage) : d0 = LBA, d1 = nombre, a0 = dest
read_block:
        move.l  d1,d7
        move.l  a0,a5
        bsr     start_read
        move.b  #3,GA_CDCMODE
1:      move.w  #600,d6                   | ~8 s
2:      bsr     f_cdcstat
        bcc.s   3f
        bsr     waitint
        dbf     d6,2b
        ori.b   #1,ccr
        rts
3:      move.b  #3,GA_CDCMODE
        bsr     f_cdcread
        bcs.s   1b
        move.l  a5,a0
        lea     dbg,a1
        bsr     f_cdctrn
        move.l  a0,a5
        bsr     f_cdcack
        subq.l  #1,d7
        bne.s   1b
        bsr     f_cdcstop
        andi.b  #0xFE,ccr
        rts
| attend une interruption CDD (le BIOS n'a pas encore d'INT2 au demarrage)
waitint:
        stop    #0x2000
        rts

| ===========================================================================
|  Musique CD
| ===========================================================================
| d0.w = piste -> d0.l LBA debut, d1.l LBA fin (debut piste suivante)
track_bounds:
        movem.l d2-d3/a0,-(sp)
        lea     toc-4,a0
        andi.w  #0xFF,d0
        move.w  d0,d3
        move.w  d0,d2
        lsl.w   #2,d2
        move.l  (a0,d2.w),d0
        lsr.l   #8,d0
        bsr     msf_to_lba
        move.l  d0,-(sp)
        cmp.b   lasttrk,d3
        bhs.s   1f
        move.l  4(a0,d2.w),d0
        bra.s   2f
1:      move.l  leadout,d0
2:      lsr.l   #8,d0
        bsr     msf_to_lba
        move.l  d0,d1
        move.l  (sp)+,d0
        movem.l (sp)+,d2-d3/a0
        rts

| d0.w = piste, d2.b = mode
music_play:
        move.w  sr,-(sp)
        move.w  #0x2700,sr
        clr.b   readact
        bsr     cdc_dec_off
        move.b  d0,mustrk
        move.b  d0,curtrk
        bsr     track_bounds
        move.l  d0,musstart
        move.l  d1,musend
        move.b  d2,musmode
        clr.b   paused
        move.l  d0,d1
        moveq   #3,d0
        bsr     cdd_msf_cmd
        move.w  (sp)+,sr
        rts

music_step:
        move.b  musmode,d0
        cmpi.b  #2,d0
        blo.s   9f
        tst.b   seeking
        bne.s   9f
        cmpi.b  #1,drvstat
        bne.s   9f
        move.l  curlba,d1
        cmp.l   musend,d1
        blo.s   9f
        cmpi.b  #3,d0
        beq.s   1f
        clr.b   musmode                   | une fois : pause a la fin
        moveq   #6,d0
        bra     cdd_simple
1:      move.l  musstart,d1
        moveq   #3,d0
        bra     cdd_msf_cmd
9:      rts

fader_step:
        move.w  faderv,d0
        move.w  fadert,d1
        cmp.w   d0,d1
        beq.s   9f
        bhi.s   1f
        sub.w   fadersp,d0
        bcs.s   2f
        cmp.w   d1,d0
        bge.s   3f
2:      move.w  d1,d0
        bra.s   3f
1:      add.w   fadersp,d0
        cmp.w   d1,d0
        ble.s   3f
        move.w  d1,d0
3:      move.w  d0,faderv
        bsr     fader_write
9:      rts
fader_write:
        move.w  faderv,d0
        cmp.w   master,d0
        bls.s   1f
        move.w  master,d0
1:      lsl.w   #4,d0
        move.w  d0,GA_FADER
        rts

| met a jour la table CDSTAT (0x5E80)
cdstat_update:
        movem.l d1/a1,-(sp)
        lea     CDSTAT,a0
        move.b  (a0),d0
        andi.b  #0xF0,d0                  | garder l'etat lecteur
        tst.b   musmode
        beq.s   1f
        ori.b   #0x01,d0
        tst.b   paused
        beq.s   1f
        ori.b   #0x04,d0
1:      tst.b   seeking
        beq.s   2f
        tst.b   musmode
        beq.s   2f
        ori.b   #0x08,d0
2:      tst.b   d0                        | disque pret, pas de musique : en pause
        bne.s   21f                       | (05, comme le lecteur arrete sur la piste)
        moveq   #5,d0
21:     move.b  d0,(a0)
        cmpi.b  #1,drvstat                | en lecture : piste d'apres la position
        bne.s   22f
        tst.b   musmode
        beq.s   22f
        move.l  curlba,d0
        bsr     lba_track
        move.b  d0,curtrk
22:     clr.b   6(a0)
        move.b  curtrk,7(a0)
        moveq   #0,d0
        tst.b   readact
        beq.s   3f
        moveq   #1,d0
        tst.b   seeking
        beq.s   3f
        moveq   #9,d0
3:      move.b  d0,1(a0)
        move.b  rx,4(a0)
        move.b  rx+1,5(a0)
        moveq   #0,d1                     | drapeau de piste : 04 = donnees
        moveq   #0,d0
        move.b  curtrk,d0
        beq.s   23f
        lsl.w   #2,d0
        lea     toc-4,a1
        cmpi.b  #0xFF,3(a1,d0.w)
        bne.s   23f
        moveq   #4,d1
23:     move.l  curlba,d0                 | +8 : temps absolu MM SS FF drapeau
        bsr     lba_to_msf
        lsl.l   #8,d0
        move.b  d1,d0
        move.l  d0,8(a0)
        moveq   #0,d0                     | +C : temps dans la piste MM SS FF drapeau
        move.b  curtrk,d0
        beq.s   24f
        move.l  d1,-(sp)
        bsr     track_bounds              | d0 = debut de la piste
        move.l  (sp)+,d1
        neg.l   d0
        add.l   curlba,d0
        bpl.s   25f
24:     moveq   #0,d0
25:     subi.l  #150,d0
        bsr     lba_to_msf
        lsl.l   #8,d0
        move.b  d1,d0
        move.l  d0,12(a0)
        move.b  firsttrk,d0
        bsr     bin2bcd
        move.b  d0,0x10(a0)
        move.b  lasttrk,d0
        bsr     bin2bcd
        move.b  d0,0x11(a0)
        move.l  leadout,0x14(a0)
        move.w  master,d0
        swap    d0
        move.w  faderv,d0
        lsl.w   #4,d0
        move.l  d0,0x18(a0)
        movem.l (sp)+,d1/a1
        rts

| ===========================================================================
|  _CDBIOS : d0.w = fonction
| ===========================================================================
cdbios:
        andi.w  #0xFF,d0
        cmpi.w  #0x80,d0
        bhs.s   1f
        cmpi.w  #0x22,d0
        bhs.s   8f
        add.w   d0,d0
        move.w  tab_lo(pc,d0.w),d0
        jmp     tab_lo(pc,d0.w)
1:      subi.w  #0x80,d0
        cmpi.w  #0x19,d0
        bhs.s   8f
        add.w   d0,d0
        move.w  tab_hi(pc,d0.w),d0
        jmp     tab_hi(pc,d0.w)
8:      andi.b  #0xFE,ccr
        rts

        .macro  ent lbl, base
        .word   \lbl-\base
        .endm

tab_lo:
        ent f_none,tab_lo      | 00
        ent f_none,tab_lo      | 01
        ent f_mscstop,tab_lo   | 02
        ent f_pauseon,tab_lo   | 03
        ent f_pauseoff,tab_lo  | 04
        ent f_none,tab_lo      | 05 scan
        ent f_none,tab_lo      | 06
        ent f_none,tab_lo      | 07
        ent f_rompauseon,tab_lo| 08
        ent f_rompauseoff,tab_lo | 09
        ent f_none,tab_lo      | 0A drvopen
        ent f_none,tab_lo      | 0B
        ent f_none,tab_lo      | 0C
        ent f_none,tab_lo      | 0D
        ent f_none,tab_lo      | 0E
        ent f_none,tab_lo      | 0F
        ent f_drvinit,tab_lo   | 10
        ent f_mscplay,tab_lo   | 11
        ent f_mscplay1,tab_lo  | 12
        ent f_mscplayr,tab_lo  | 13
        ent f_mscplayt,tab_lo  | 14
        ent f_mscseek,tab_lo   | 15
        ent f_mscseekt,tab_lo  | 16
        ent f_romread,tab_lo   | 17
        ent f_romseek,tab_lo   | 18
        ent f_mscseek,tab_lo   | 19
        ent f_none,tab_lo      | 1A
        ent f_none,tab_lo      | 1B
        ent f_none,tab_lo      | 1C
        ent f_none,tab_lo      | 1D
        ent f_none,tab_lo      | 1E
        ent f_none,tab_lo      | 1F
        ent f_romreadn,tab_lo  | 20
        ent f_romreade,tab_lo  | 21
tab_hi:
        ent f_cdbchk,tab_hi    | 80
        ent f_cdbstat,tab_hi   | 81
        ent f_none,tab_hi      | 82 tocwrite
        ent f_tocread,tab_hi   | 83
        ent f_none,tab_hi      | 84 cdbpause
        ent f_fdrset,tab_hi    | 85
        ent f_fdrchg,tab_hi    | 86
        ent f_cdcstart,tab_hi  | 87
        ent f_cdcstart,tab_hi  | 88
        ent f_cdcstop,tab_hi   | 89
        ent f_cdcstat,tab_hi   | 8A
        ent f_cdcread,tab_hi   | 8B
        ent f_cdctrn,tab_hi    | 8C
        ent f_cdcack,tab_hi    | 8D
        ent f_none,tab_hi      | 8E scdinit
        ent f_none,tab_hi      | 8F
        ent f_none,tab_hi      | 90
        ent f_none,tab_hi      | 91
        ent f_none,tab_hi      | 92
        ent f_none,tab_hi      | 93
        ent f_none,tab_hi      | 94
        ent f_none,tab_hi      | 95 ledset
        ent f_none,tab_hi      | 96
        ent f_none,tab_hi      | 97
        ent f_none,tab_hi      | 98

f_none:
        andi.b  #0xFE,ccr
        rts

f_mscstop:
        clr.b   musmode
        clr.b   paused
        moveq   #6,d0
        bsr     cdd_simple
        bra     f_none
f_pauseon:
        st      paused
        moveq   #6,d0
        bsr     cdd_simple
        bra     f_none
f_pauseoff:
        clr.b   paused
        moveq   #7,d0
        bsr     cdd_simple
        bra     f_none
f_rompauseon:
        clr.b   readact
        bsr     cdc_dec_off
        moveq   #6,d0
        bsr     cdd_simple
        bra     f_none
f_rompauseoff:
        move.b  #1,readact
        bsr     restart_read
        bra     f_none
f_drvinit:
        bsr     toc_start
        bra     f_none
f_mscplay:
        moveq   #1,d2
        bra.s   mp
f_mscplay1:
        moveq   #2,d2
        bra.s   mp
f_mscplayr:
        moveq   #3,d2
mp:     move.w  (a0),d0
        bsr     music_play
        bra     f_none
f_mscplayt:
        move.w  sr,-(sp)
        move.w  #0x2700,sr
        clr.b   readact
        bsr     cdc_dec_off
        move.b  #1,musmode
        clr.b   paused
        move.l  (a0),d0
        bsr     msf_to_lba
        move.l  d0,d1
        moveq   #3,d0
        bsr     cdd_msf_cmd
        move.w  (sp)+,sr
        bra     f_none
f_mscseek:
        move.w  (a0),d0
        move.b  d0,curtrk
        bsr     track_bounds
        move.l  d0,d1
        bra.s   ms2
f_mscseekt:
        move.l  (a0),d0
        bsr     msf_to_lba
        move.l  d0,d1
        bsr     lba_track
        move.b  d0,curtrk
ms2:    clr.b   musmode
        moveq   #4,d0
        bsr     cdd_msf_cmd
        bra     f_none
f_romread:
        move.l  (a0),d0
        moveq   #0,d1
        bsr     start_read
        bra     f_none
f_romseek:
        clr.b   readact
        bsr     cdc_dec_off
        move.l  (a0),d1
        moveq   #4,d0
        bsr     cdd_msf_cmd
        bra     f_none
f_romreadn:
        move.l  (a0),d0
        move.l  4(a0),d1
        bsr     start_read
        bra     f_none
f_romreade:
        move.l  (a0),d0
        move.l  4(a0),d1
        sub.l   d0,d1
        bhi.s   1f
        moveq   #1,d1
1:      bsr     start_read
        bra     f_none

f_cdbchk:
        tst.b   cmdpend
        bne.s   1f
        tst.b   tocstate
        bne.s   1f
        tst.b   seeking
        bne.s   1f
        andi.b  #0xFE,ccr
        rts
1:      ori.b   #1,ccr
        rts
f_cdbstat:
        move.w  sr,-(sp)
        move.w  #0x2700,sr
        bsr     cdstat_update
        move.w  (sp)+,sr
        lea     CDSTAT,a0
        andi.b  #0xFE,ccr
        rts
f_tocread:
        moveq   #0,d0
        move.b  d1,d0
        beq.s   8f
        cmp.b   firsttrk,d0
        blo.s   8f
        cmp.b   lasttrk,d0
        bhi.s   8f
        lea     toc-4,a0
        move.w  d0,d2
        add.w   d2,d2
        add.w   d2,d2
        move.l  (a0,d2.w),d1              | MM SS FF type
        move.l  d1,d2
        clr.b   d1
        or.b    d0,d1                     | numero de piste dans l'octet bas
        move.l  d1,d0
        moveq   #0,d1
        tst.b   d2
        beq.s   1f
        moveq   #-1,d1
1:      andi.b  #0xFE,ccr
        rts
8:      moveq   #0,d0
        moveq   #0,d1
        ori.b   #1,ccr
        rts
f_fdrset:
        move.w  d1,d0
        andi.w  #0x7FFF,d0
        cmpi.w  #0x400,d0
        bls.s   1f
        move.w  #0x400,d0
1:      tst.w   d1
        bpl.s   2f
        move.w  d0,master
        bra.s   3f
2:      move.w  d0,faderv
        move.w  d0,fadert
3:      bsr     fader_write
        bra     f_none
f_fdrchg:
        move.w  d1,d0                     | pas
        bne.s   1f
        moveq   #1,d0
1:      move.w  d0,fadersp
        swap    d1
        cmpi.w  #0x400,d1
        bls.s   2f
        move.w  #0x400,d1
2:      move.w  d1,fadert
        bra     f_none
f_cdcstart:
        move.w  sr,-(sp)
        move.w  #0x2700,sr
        clr.b   qhead
        clr.b   qtail
        clr.b   qcount
        move.b  #2,readact
        moveq   #-1,d0
        move.l  d0,readend
        bsr     cdc_dec_on
        move.w  (sp)+,sr
        bra     f_none
f_cdcstop:
        move.w  sr,-(sp)
        move.w  #0x2700,sr
        clr.b   readact
        clr.b   needres
        clr.b   qhead
        clr.b   qtail
        clr.b   qcount
        bsr     cdc_dec_off
        move.w  (sp)+,sr
        bra     f_none
f_cdcstat:
        tst.b   qcount
        beq.s   1f
        andi.b  #0xFE,ccr
        rts
1:      ori.b   #1,ccr
        rts
f_cdcread:
        tst.b   qcount
        beq.s   8f
        moveq   #0,d1
        move.b  qhead,d1
        lsl.w   #3,d1
        lea     queue,a0
        move.l  (a0,d1.w),d0              | en-tete
        move.w  4(a0,d1.w),d1             | PT
        addq.w  #4,d1
        andi.w  #0x3FFF,d1
        move.b  #0x02,GA_CDCRS0           | DBCL, DBCH, DACL, DACH, DTRG
        move.b  #0xFF,GA_CDCRS1
        move.b  #0x07,GA_CDCRS1
        move.b  d1,GA_CDCRS1
        lsr.w   #8,d1
        move.b  d1,GA_CDCRS1
        clr.b   GA_CDCRS1
        andi.b  #0xFE,ccr
        rts
8:      ori.b   #1,ccr
        rts
f_cdctrn:
        move.l  d2,-(sp)
        move.w  #0x7FFF,d2
1:      btst    #6,GA_CDCMODE             | DSR
        bne.s   2f
        dbf     d2,1b
        move.l  (sp)+,d2
        ori.b   #1,ccr
        rts
2:      move.w  #1023,d2
3:      move.w  GA_HOST,(a0)+
        dbf     d2,3b
        moveq   #0,d2
        move.b  qhead,d2
        lsl.w   #3,d2
        move.l  a2,-(sp)
        lea     queue,a2
        move.l  (a2,d2.w),(a1)+
        move.l  (sp)+,a2
        move.l  (sp)+,d2
        andi.b  #0xFE,ccr
        rts
f_cdcack:
        move.w  sr,-(sp)
        move.w  #0x2700,sr
        tst.b   qcount
        beq.s   1f
        subq.b  #1,qcount
        move.b  qhead,d0
        addq.b  #1,d0
        andi.b  #QSIZE-1,d0
        move.b  d0,qhead
1:      tst.b   needres
        beq.s   2f
        tst.b   qcount
        bne.s   2f
        tst.b   readact
        beq.s   2f
        bsr     restart_read
2:      move.w  (sp)+,sr
        bra     f_none

| ===========================================================================
|  _BURAM (sauvegardes) : etape 3, pour l'instant "pas de memoire"
| ===========================================================================
buram:
        movem.l d0-d1/a0-a1,-(sp)       | struct regs {d0,d1,a0,a1}
        move.l  sp,a1                   | a1 = struct regs (pile du jeu)
        cmpa.l  #STACKTOP,a1            | appelant deja sur la pile du BIOS
        bhi.s   2f                      | (module en mode 1) : la garder
        cmpa.l  #V+0x400,a1
        bhs.s   3f
2:      lea     STACKTOP,sp             | pile propre au BIOS pendant l'appel
3:
        move.l  a1,-(sp)                | (le jeu a peu de place sous sa pile)
        move.l  a1,-(sp)
        moveq   #0,d1
        move.w  d0,d1
        move.l  d1,-(sp)
        jsr     (bios_buram).l          | code C (buram, licence MIT)
        addq.l  #8,sp
        move.l  (sp)+,sp                | retour sur la pile du jeu
        tst.l   d0
        movem.l (sp)+,d0-d1/a0-a1       | ne change pas les drapeaux
        beq.s   1f
        ori.b   #1,ccr
        rts
1:      andi.b  #0xFE,ccr
        rts

        .equ    bios_buram, 0x1800
        .org    0x1800
        .incbin "../buram/buram.bin"


| ===========================================================================
|  Table des sauts du systeme (0x5F00 - 0x5FFF)
| ===========================================================================
        .org 0x5F0A
        jmp     (setjmptbl).l
        jmp     (waitvsync).l
        jmp     (buram).l
        jmp     (cdboot).l
        jmp     (cdbios).l
        jmp     (rts_stub).l                  | USERCALL0
        jmp     (rts_stub).l                  | USERCALL1
        jmp     (rts_stub).l                  | USERCALL2
        jmp     (rts_stub).l                  | USERCALL3
        .org 0x5F40
        jmp     (exc_loop).l                  | erreur d'adresse
        jmp     (exc_loop).l                  | instruction illegale
        jmp     (exc_loop).l                  | division par zero
        jmp     (exc_rte).l                   | CHK
        jmp     (exc_rte).l                   | TRAPV
        jmp     (exc_loop).l                  | privilege
        jmp     (exc_rte).l                   | trace
        jmp     (exc_loop).l                  | ligne A
        jmp     (exc_loop).l                  | ligne F
        jmp     (exc_rte).l                   | niv 1 (graphismes)
        jmp     (int2).l                      | niv 2 (du processeur principal)
        jmp     (exc_rte).l                   | niv 3 (minuterie)
        jmp     (int4).l                      | niv 4 (lecteur CDD)
        jmp     (int5).l                      | niv 5 (decodeur CDC)
        jmp     (exc_rte).l                   | niv 6 (sous-code)
        jmp     (exc_rte).l                   | niv 7
        .rept 16
        jmp     (exc_rte).l                   | TRAP 0-15
        .endr
        .org 0x6000
