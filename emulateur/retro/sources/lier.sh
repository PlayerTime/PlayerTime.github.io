#!/bin/bash
# lier.sh <archive du cœur> <nom de sortie>
set -e
source /home/user/build/emsdk/emsdk_env.sh >/dev/null 2>&1
FN='["_pt_options","_pt_camera_permise","_pt_charger","_pt_port","_pt_manette","_pt_run","_pt_reset","_pt_arreter","_pt_image","_pt_image_l","_pt_image_h","_pt_image_neuve","_pt_son","_pt_son_n","_pt_ips","_pt_frequence","_pt_rapport","_pt_etat_taille","_pt_etat_sauver","_pt_etat_charger","_pt_memoire","_pt_memoire_taille","_pt_camera_allumee","_pt_camera_image","_pt_malloc","_pt_free"'"${FN_PLUS:-}"']'
mkdir -p /home/user/build/sortie
if head -c 7 "$1" | grep -q "!<arch>"; then A=/tmp/coeur_$2.a; else A=/tmp/coeur_$2.o; fi; cp "$1" $A
emcc -O3 -c /home/user/build/glue/pt_retro.c -I/home/user/build/glue -o /tmp/pt_retro.o
em++ -O3 /tmp/pt_retro.o $A ${3:-} -o /home/user/build/sortie/$2.js \
  -sMODULARIZE=1 -sEXPORT_ES6=1 -sEXPORT_NAME=coeur -sENVIRONMENT=web,worker \
  -sALLOW_MEMORY_GROWTH=1 -sINITIAL_MEMORY=33554432 -sFILESYSTEM=1 -sFORCE_FILESYSTEM=1 \
  -sEXPORTED_FUNCTIONS="$FN" -sEXPORTED_RUNTIME_METHODS='["FS","HEAPU8","HEAP16","HEAPU32","stringToNewUTF8","UTF8ToString"]' \
  -sSTACK_SIZE=1048576 -sASSERTIONS=0 -sEXIT_RUNTIME=0 -sINVOKE_RUN=0
ls -la /home/user/build/sortie/$2.*
