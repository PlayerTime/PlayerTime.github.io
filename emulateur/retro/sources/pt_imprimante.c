/* Branchement de l'imprimante Game Boy sur le cœur Gambatte (émulateur web Player Time) */
#include <stdint.h>
#include <emscripten.h>
#define EXPORT EMSCRIPTEN_KEEPALIVE
extern unsigned char (*pt_serie_gb)(unsigned char);
unsigned char imprimante_octet(unsigned char o);
void imprimante_image(void);
void imprimante_reset(void);
unsigned imprimante_feuilles(void);
unsigned imprimante_feuille_lignes(void);
const uint8_t *imprimante_feuille(void);
EXPORT void pt_imprimante_brancher(int oui) { imprimante_reset(); pt_serie_gb = oui ? imprimante_octet : 0; }
EXPORT void pt_imprimante_image(void) { imprimante_image(); }
EXPORT unsigned pt_imprimante_feuilles(void) { return imprimante_feuilles(); }
EXPORT unsigned pt_imprimante_lignes(void) { return imprimante_feuille_lignes(); }
EXPORT const uint8_t *pt_imprimante_papier(void) { return imprimante_feuille(); }
