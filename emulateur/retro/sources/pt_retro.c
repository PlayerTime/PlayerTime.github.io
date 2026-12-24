/* Émulateur web Player Time : petit frontal libretro compilé avec un cœur en WebAssembly.
 * Le JavaScript (retro.js) appelle pt_run() une fois par image, lit l'image (RGBA) et le son,
 * donne les manettes, l'image de la caméra, et sauve/charge l'état en mémoire (pour le rollback).
 * Licence : comme le cœur avec lequel il est lié (GPL pour Gambatte et Beetle PCE). */
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <stdarg.h>
#include <emscripten.h>
#include "libretro.h"

#define EXPORT EMSCRIPTEN_KEEPALIVE

static enum retro_pixel_format pixfmt = RETRO_PIXEL_FORMAT_0RGB1555;
static uint32_t *image_rgba = NULL;
static unsigned image_l = 0, image_h = 0, image_cap = 0;
static int image_neuve = 0;

#define SON_MAX (48000 * 2)
static int16_t son[SON_MAX];
static unsigned son_n = 0;

static uint16_t manettes[8];
static int16_t analogique[8][4];

static struct retro_system_av_info av;
static struct retro_game_info jeu;

/* options du cœur : "cle=valeur\n" donné par le JS */
static char options[8192];
static char valeur_tmp[256];
static int options_changees = 0;

static struct retro_camera_callback camera;
static int camera_presente = 0, camera_allumee = 0;
static int camera_voulue = 1; /* le JS dit si une caméra existe (sinon le cœur fait du bruit) */

static void journal(enum retro_log_level niveau, const char *fmt, ...)
{
   va_list va;
   (void)niveau;
   va_start(va, fmt);
   vprintf(fmt, va);
   va_end(va);
}

static const char *chercher_option(const char *cle)
{
   size_t n = strlen(cle);
   const char *p = options;
   while (*p) {
      const char *fin = strchr(p, '\n');
      if (!fin) fin = p + strlen(p);
      if ((size_t)(fin - p) > n && strncmp(p, cle, n) == 0 && p[n] == '=') {
         size_t l = fin - (p + n + 1);
         if (l >= sizeof(valeur_tmp)) l = sizeof(valeur_tmp) - 1;
         memcpy(valeur_tmp, p + n + 1, l);
         valeur_tmp[l] = 0;
         return valeur_tmp;
      }
      p = *fin ? fin + 1 : fin;
   }
   return NULL;
}

/* valeur par défaut d'une option déclarée par SET_VARIABLES : "Description; a|b|c" -> a */
static char defauts[16384];
static void noter_defauts(const struct retro_variable *v)
{
   defauts[0] = 0;
   for (; v && v->key; v++) {
      const char *p = strchr(v->value, ';');
      if (!p) continue;
      p++;
      while (*p == ' ') p++;
      const char *bar = strchr(p, '|');
      size_t l = bar ? (size_t)(bar - p) : strlen(p);
      size_t used = strlen(defauts);
      if (used + strlen(v->key) + l + 3 >= sizeof(defauts)) break;
      sprintf(defauts + used, "%s=%.*s\n", v->key, (int)l, p);
   }
}
static const char *defaut_de(const char *cle)
{
   static char tmp[256];
   size_t n = strlen(cle);
   const char *p = defauts;
   while (*p) {
      const char *fin = strchr(p, '\n');
      if (!fin) break;
      if ((size_t)(fin - p) > n && strncmp(p, cle, n) == 0 && p[n] == '=') {
         size_t l = fin - (p + n + 1);
         if (l >= sizeof(tmp)) l = sizeof(tmp) - 1;
         memcpy(tmp, p + n + 1, l); tmp[l] = 0;
         return tmp;
      }
      p = fin + 1;
   }
   return NULL;
}

static bool camera_start(void) { camera_allumee = 1; return true; }
static void camera_stop(void) { camera_allumee = 0; }

static bool environnement(unsigned cmd, void *data)
{
   unsigned c = cmd & ~RETRO_ENVIRONMENT_EXPERIMENTAL;
   switch (c) {
   case (RETRO_ENVIRONMENT_GET_CAN_DUPE & ~RETRO_ENVIRONMENT_EXPERIMENTAL): *(bool *)data = true; return true;
   case (RETRO_ENVIRONMENT_SET_PIXEL_FORMAT & ~RETRO_ENVIRONMENT_EXPERIMENTAL): {
      enum retro_pixel_format f = *(enum retro_pixel_format *)data;
      if (f > RETRO_PIXEL_FORMAT_RGB565) return false;
      pixfmt = f; return true;
   }
   case (RETRO_ENVIRONMENT_GET_SYSTEM_DIRECTORY & ~RETRO_ENVIRONMENT_EXPERIMENTAL): *(const char **)data = "/systeme"; return true;
   case (RETRO_ENVIRONMENT_GET_SAVE_DIRECTORY & ~RETRO_ENVIRONMENT_EXPERIMENTAL): *(const char **)data = "/sauvegardes"; return true;
   case (RETRO_ENVIRONMENT_GET_CORE_ASSETS_DIRECTORY & ~RETRO_ENVIRONMENT_EXPERIMENTAL): *(const char **)data = "/systeme"; return true;
   case (RETRO_ENVIRONMENT_GET_LOG_INTERFACE & ~RETRO_ENVIRONMENT_EXPERIMENTAL):
      ((struct retro_log_callback *)data)->log = journal; return true;
   case (RETRO_ENVIRONMENT_GET_CORE_OPTIONS_VERSION & ~RETRO_ENVIRONMENT_EXPERIMENTAL): *(unsigned *)data = 0; return true;
   case (RETRO_ENVIRONMENT_SET_VARIABLES & ~RETRO_ENVIRONMENT_EXPERIMENTAL): noter_defauts((const struct retro_variable *)data); return true;
   case (RETRO_ENVIRONMENT_GET_VARIABLE & ~RETRO_ENVIRONMENT_EXPERIMENTAL): {
      struct retro_variable *v = (struct retro_variable *)data;
      const char *val = chercher_option(v->key);
      if (!val) val = defaut_de(v->key);
      v->value = val;
      return val != NULL;
   }
   case (RETRO_ENVIRONMENT_GET_VARIABLE_UPDATE & ~RETRO_ENVIRONMENT_EXPERIMENTAL):
      *(bool *)data = options_changees; options_changees = 0; return true;
   case (RETRO_ENVIRONMENT_GET_INPUT_BITMASKS & ~RETRO_ENVIRONMENT_EXPERIMENTAL): return true;
   case (RETRO_ENVIRONMENT_SET_GEOMETRY & ~RETRO_ENVIRONMENT_EXPERIMENTAL):
      av.geometry = *(const struct retro_game_geometry *)data; return true;
   case (RETRO_ENVIRONMENT_SET_SYSTEM_AV_INFO & ~RETRO_ENVIRONMENT_EXPERIMENTAL):
      av = *(const struct retro_system_av_info *)data; return true;
   case (RETRO_ENVIRONMENT_GET_CAMERA_INTERFACE & ~RETRO_ENVIRONMENT_EXPERIMENTAL): {
      struct retro_camera_callback *cb = (struct retro_camera_callback *)data;
      if (!camera_voulue) return false;
      camera = *cb;
      cb->start = camera_start;
      cb->stop = camera_stop;
      camera_presente = 1;
      return true;
   }
   case (RETRO_ENVIRONMENT_GET_LANGUAGE & ~RETRO_ENVIRONMENT_EXPERIMENTAL): *(unsigned *)data = RETRO_LANGUAGE_FRENCH; return true;
   case (RETRO_ENVIRONMENT_SET_SUPPORT_NO_GAME & ~RETRO_ENVIRONMENT_EXPERIMENTAL): return true;
   case (RETRO_ENVIRONMENT_GET_AUDIO_VIDEO_ENABLE & ~RETRO_ENVIRONMENT_EXPERIMENTAL): *(int *)data = 3; return true;
   case (RETRO_ENVIRONMENT_GET_FASTFORWARDING & ~RETRO_ENVIRONMENT_EXPERIMENTAL): *(bool *)data = false; return true;
   default: return false;
   }
}

static void video(const void *donnees, unsigned l, unsigned h, size_t pas)
{
   if (!donnees) return; /* image répétée */
   if (l * h > image_cap) {
      free(image_rgba);
      image_cap = l * h;
      image_rgba = (uint32_t *)malloc(image_cap * 4);
   }
   image_l = l; image_h = h;
   for (unsigned y = 0; y < h; y++) {
      uint32_t *dst = image_rgba + y * l;
      if (pixfmt == RETRO_PIXEL_FORMAT_XRGB8888) {
         const uint32_t *src = (const uint32_t *)((const uint8_t *)donnees + y * pas);
         for (unsigned x = 0; x < l; x++) {
            uint32_t p = src[x];
            dst[x] = 0xFF000000u | ((p & 0xFF) << 16) | (p & 0xFF00) | ((p >> 16) & 0xFF);
         }
      } else if (pixfmt == RETRO_PIXEL_FORMAT_RGB565) {
         const uint16_t *src = (const uint16_t *)((const uint8_t *)donnees + y * pas);
         for (unsigned x = 0; x < l; x++) {
            uint16_t p = src[x];
            uint32_t r = (p >> 11) & 31, g = (p >> 5) & 63, b = p & 31;
            r = (r << 3) | (r >> 2); g = (g << 2) | (g >> 4); b = (b << 3) | (b >> 2);
            dst[x] = 0xFF000000u | (b << 16) | (g << 8) | r;
         }
      } else {
         const uint16_t *src = (const uint16_t *)((const uint8_t *)donnees + y * pas);
         for (unsigned x = 0; x < l; x++) {
            uint16_t p = src[x];
            uint32_t r = (p >> 10) & 31, g = (p >> 5) & 31, b = p & 31;
            r = (r << 3) | (r >> 2); g = (g << 3) | (g >> 2); b = (b << 3) | (b >> 2);
            dst[x] = 0xFF000000u | (b << 16) | (g << 8) | r;
         }
      }
   }
   image_neuve = 1;
}

static void son_un(int16_t g, int16_t d)
{
   if (son_n + 2 <= SON_MAX) { son[son_n++] = g; son[son_n++] = d; }
}
static size_t son_lot(const int16_t *s, size_t images)
{
   size_t n = images * 2;
   if (son_n + n > SON_MAX) n = SON_MAX - son_n;
   memcpy(son + son_n, s, n * 2);
   son_n += n;
   return images;
}
static void lire_manettes(void) {}
static int16_t etat_manette(unsigned port, unsigned appareil, unsigned index, unsigned id)
{
   if (port >= 8) return 0;
   appareil &= RETRO_DEVICE_MASK;
   if (appareil == RETRO_DEVICE_JOYPAD) {
      if (id == RETRO_DEVICE_ID_JOYPAD_MASK) return manettes[port];
      return (manettes[port] >> id) & 1;
   }
   if (appareil == RETRO_DEVICE_ANALOG && index < 2 && id < 2) return analogique[port][index * 2 + id];
   return 0;
}

/* ---------------------------------------------------------------- fonctions pour le JS */
EXPORT void pt_options(const char *texte)
{
   strncpy(options, texte, sizeof(options) - 1);
   options[sizeof(options) - 1] = 0;
   options_changees = 1;
}
EXPORT void pt_camera_permise(int oui) { camera_voulue = oui; }

EXPORT int pt_charger(const char *chemin, const uint8_t *donnees, unsigned taille)
{
   retro_set_environment(environnement);
   retro_set_video_refresh(video);
   retro_set_audio_sample(son_un);
   retro_set_audio_sample_batch(son_lot);
   retro_set_input_poll(lire_manettes);
   retro_set_input_state(etat_manette);
   retro_init();
   jeu.path = chemin;
   jeu.data = donnees;
   jeu.size = taille;
   jeu.meta = NULL;
   if (!retro_load_game(&jeu)) return 0;
   retro_get_system_av_info(&av);
   for (unsigned p = 0; p < 2; p++) retro_set_controller_port_device(p, RETRO_DEVICE_JOYPAD);
   if (camera_presente && camera.initialized) camera.initialized();
   return 1;
}
EXPORT void pt_port(unsigned port, unsigned appareil) { retro_set_controller_port_device(port, appareil); }
EXPORT void pt_manette(unsigned port, unsigned masque) { if (port < 8) manettes[port] = (uint16_t)masque; }
EXPORT void pt_run(void) { son_n = 0; image_neuve = 0; retro_run(); }
EXPORT void pt_reset(void) { retro_reset(); }
EXPORT void pt_arreter(void) { retro_unload_game(); retro_deinit(); }

EXPORT uint32_t *pt_image(void) { return image_rgba; }
EXPORT unsigned pt_image_l(void) { return image_l; }
EXPORT unsigned pt_image_h(void) { return image_h; }
EXPORT int pt_image_neuve(void) { return image_neuve; }
EXPORT int16_t *pt_son(void) { return son; }
EXPORT unsigned pt_son_n(void) { return son_n / 2; }
EXPORT double pt_ips(void) { return av.timing.fps; }
EXPORT double pt_frequence(void) { return av.timing.sample_rate; }
EXPORT double pt_rapport(void)
{
   if (av.geometry.aspect_ratio > 0) return av.geometry.aspect_ratio;
   return av.geometry.base_height ? (double)av.geometry.base_width / av.geometry.base_height : 4.0 / 3.0;
}

EXPORT unsigned pt_etat_taille(void) { return (unsigned)retro_serialize_size(); }
EXPORT int pt_etat_sauver(void *dst, unsigned taille) { return retro_serialize(dst, taille); }
EXPORT int pt_etat_charger(const void *src, unsigned taille) { return retro_unserialize(src, taille); }

EXPORT void *pt_memoire(unsigned quoi) { return retro_get_memory_data(quoi); }
EXPORT unsigned pt_memoire_taille(unsigned quoi) { return (unsigned)retro_get_memory_size(quoi); }

EXPORT int pt_camera_allumee(void) { return camera_presente && camera_allumee; }
EXPORT void pt_camera_image(const uint32_t *xrgb, unsigned l, unsigned h)
{
   if (camera_presente && camera_allumee && camera.frame_raw_framebuffer)
      camera.frame_raw_framebuffer(xrgb, l, h, l * 4);
}
EXPORT void *pt_malloc(unsigned n) { return malloc(n); }
EXPORT void pt_free(void *p) { free(p); }
