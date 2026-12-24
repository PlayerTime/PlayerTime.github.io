/* Imprimante Game Boy (Game Boy Printer) émulée - Player Time
 *
 * Le jeu envoie des paquets sur le port série :
 *   0x88 0x33 | commande | compression | longueur (2 octets, petit-boutiste) | données | somme (2 octets) | 0x00 0x00
 * Pendant les deux derniers octets, l'imprimante répond 0x81 (« je suis là ») puis son état.
 * Commandes : 0x01 initialiser, 0x02 imprimer, 0x04 données (tuiles 2 bits/pixel, 20 tuiles de large),
 *             0x0F demander l'état.
 *
 * Le papier sort en bandes de 160 pixels de large, une teinte (0 à 3) par octet, 0 = papier blanc.
 * Une « feuille » est terminée quand le jeu demande une marge après l'impression (ou au bout d'un
 * moment sans rien recevoir) : le frontal la récupère avec imprimante_feuille().
 *
 * Code C autonome (sans dépendance), pour l'émulateur web et plus tard celui de Windows.
 * Licence : comme le reste de Player Time (code original).
 */
#include <stdint.h>
#include <string.h>
#include <stdlib.h>

#define LARGEUR 160
#define TAMPON_MAX (LARGEUR * 16 * 64)      /* données reçues avant impression : 64 bandes */
#define PAPIER_MAX (LARGEUR * 16 * 200)     /* une feuille : 200 bandes de 16 lignes */

static uint8_t tampon[TAMPON_MAX];          /* octets de tuiles reçus (format Game Boy) */
static unsigned tampon_n = 0;

static uint8_t papier[PAPIER_MAX];          /* feuille en cours, une teinte par pixel */
static unsigned papier_lignes = 0;
static uint8_t feuille[PAPIER_MAX];         /* dernière feuille terminée, pour le frontal */
static unsigned feuille_lignes = 0;
static unsigned feuilles_pretes = 0;        /* compteur : augmente à chaque feuille terminée */
static unsigned marge_avant = 0, marge_apres = 0;

/* lecture d'un paquet */
static enum { MAGIE1, MAGIE2, CMD, COMP, LONG1, LONG2, DONNEES, SOMME1, SOMME2, VIVANT, ETAT } etape = MAGIE1;
static uint8_t cmd, comp;
static unsigned longueur, recus, somme, somme_recue;
static uint8_t paquet[0x290];
static uint8_t etat = 0;
static int occupe = 0;                       /* nombre de demandes d'état encore « en impression » */
static unsigned silence = 0;                 /* images sans paquet (pour finir une feuille) */

static void ajouter_donnees(const uint8_t *d, unsigned n)
{
   if (!comp) {
      if (tampon_n + n > TAMPON_MAX) n = TAMPON_MAX - tampon_n;
      memcpy(tampon + tampon_n, d, n); tampon_n += n;
      return;
   }
   /* compression RLE : bit 7 = répétition de (n & 0x7F) + 2 fois l'octet suivant, sinon n + 1 octets bruts */
   unsigned i = 0;
   while (i < n) {
      uint8_t c = d[i++];
      if (c & 0x80) {
         unsigned k = (c & 0x7F) + 2; uint8_t v = i < n ? d[i++] : 0;
         while (k-- && tampon_n < TAMPON_MAX) tampon[tampon_n++] = v;
      } else {
         unsigned k = c + 1;
         while (k-- && i < n && tampon_n < TAMPON_MAX) tampon[tampon_n++] = d[i++];
      }
   }
}

static void finir_feuille(void)
{
   if (!papier_lignes) return;
   memcpy(feuille, papier, papier_lignes * LARGEUR);
   feuille_lignes = papier_lignes;
   papier_lignes = 0;
   feuilles_pretes++;
}

static void imprimer(uint8_t palette)
{
   /* tampon : bandes de 20 tuiles x 2 rangées (640 octets), tuiles de 16 octets */
   unsigned rangees = tampon_n / (20 * 16);
   if (palette == 0) palette = 0xE4;          /* 0 = palette normale (comme les autres émulateurs) */
   if (marge_avant && papier_lignes) {
      /* une marge avant : on laisse un peu de papier blanc */
      unsigned m = marge_avant * 8 > 64 ? 64 : marge_avant * 8;
      if ((papier_lignes + m) * LARGEUR <= PAPIER_MAX) { memset(papier + papier_lignes * LARGEUR, 0, m * LARGEUR); papier_lignes += m; }
   }
   for (unsigned r = 0; r < rangees; r++) {
      if ((papier_lignes + 8) * LARGEUR > PAPIER_MAX) break;
      for (unsigned t = 0; t < 20; t++) {
         const uint8_t *tu = tampon + (r * 20 + t) * 16;
         for (unsigned y = 0; y < 8; y++) {
            uint8_t lo = tu[y * 2], hi = tu[y * 2 + 1];
            for (unsigned x = 0; x < 8; x++) {
               unsigned c = ((lo >> (7 - x)) & 1) | (((hi >> (7 - x)) & 1) << 1);
               papier[(papier_lignes + y) * LARGEUR + t * 8 + x] = (palette >> (c * 2)) & 3;
            }
         }
      }
      papier_lignes += 8;
   }
   tampon_n = 0;
   if (marge_apres) finir_feuille();
}

static void traiter_paquet(void)
{
   silence = 0;
   switch (cmd) {
   case 0x01: /* initialiser */
      tampon_n = 0; etat = 0; occupe = 0;
      break;
   case 0x04: /* données (longueur 0 = fin des données) */
      if (longueur) ajouter_donnees(paquet, longueur);
      etat = tampon_n ? 0x08 : 0x00;        /* 0x08 : données en attente d'impression */
      break;
   case 0x02: /* imprimer : feuilles, marges, palette, exposition */
      marge_avant = paquet[1] >> 4; marge_apres = paquet[1] & 0x0F;
      imprimer(paquet[2]);
      etat = 0x06; occupe = 4;              /* en impression pendant quelques demandes d'état */
      break;
   case 0x0F: /* état */
      if (occupe > 0 && --occupe == 0) etat = 0x04;
      else if (!occupe && etat == 0x04) etat = 0x00;
      break;
   }
}

/* Un octet échangé : le jeu envoie « o », l'imprimante renvoie la valeur de retour. */
unsigned char imprimante_octet(unsigned char o)
{
   unsigned char r = 0x00;
   switch (etape) {
   case MAGIE1: if (o == 0x88) etape = MAGIE2; break;
   case MAGIE2: etape = (o == 0x33) ? CMD : MAGIE1; break;
   case CMD:    cmd = o; somme = o; etape = COMP; break;
   case COMP:   comp = o; somme += o; etape = LONG1; break;
   case LONG1:  longueur = o; somme += o; etape = LONG2; break;
   case LONG2:  longueur |= o << 8; somme += o; recus = 0;
                if (longueur > sizeof paquet) longueur = sizeof paquet;
                etape = longueur ? DONNEES : SOMME1; break;
   case DONNEES: paquet[recus++] = o; somme += o; if (recus >= longueur) etape = SOMME1; break;
   case SOMME1: somme_recue = o; etape = SOMME2; break;
   case SOMME2: somme_recue |= o << 8; etape = VIVANT; break;
   case VIVANT: r = 0x81; etape = ETAT;   /* 0x81 : « je suis là » */
                break;
   case ETAT:   /* l'imprimante répond son état d'AVANT la commande (une impression répond 0x08 :
                 * données en attente), puis la traite : sinon la Game Boy Camera recommence
                 * l'impression sans fin (corrigé en 0.85, comme SameBoy) */
                if ((somme & 0xFFFF) != somme_recue) { etat |= 0x01; r = etat; }
                else { etat &= ~0x01; r = (cmd == 0x01) ? 0x00 : etat; traiter_paquet(); }
                etape = MAGIE1;
                break;
   }
   return r;
}

/* À appeler une fois par image : finit une feuille restée ouverte après ~2 s sans paquet. */
void imprimante_image(void)
{
   if (papier_lignes && ++silence > 120) finir_feuille();
}

void imprimante_reset(void)
{
   etape = MAGIE1; tampon_n = 0; papier_lignes = 0; etat = 0; occupe = 0; silence = 0;
}

unsigned imprimante_feuilles(void) { return feuilles_pretes; }
unsigned imprimante_feuille_lignes(void) { return feuille_lignes; }
const uint8_t *imprimante_feuille(void) { return feuille; }
