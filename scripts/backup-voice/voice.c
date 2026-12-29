/*
 * A small door on the SVOX Pico engine (svoxpico, Apache License 2.0), compiled to
 * WebAssembly with one voice inside: open it, give it a text, read its sound.
 */
#include <stdlib.h>
#include <string.h>
#include "picoapi.h"
#include "picoapid.h"
#include "memfile.h"

#define OUT __attribute__((visibility("default")))
/* The engine's own working memory. */
#define ROOM 2500000

/* The voice's two files (its text analysis, its sound), made by build.sh. */
extern const unsigned char voice_ta[], voice_sg[];
extern const int voice_ta_size, voice_sg_size;

memfile *mf_open(const char *name, const char *mode) {
  int ta = !strcmp(name, "ta.bin");
  memfile *f;
  if (mode[0] != 'r' || (!ta && strcmp(name, "sg.bin"))) return NULL;
  if (!(f = malloc(sizeof *f))) return NULL;
  f->data = ta ? voice_ta : voice_sg;
  f->size = ta ? voice_ta_size : voice_sg_size;
  f->at = 0;
  f->end = 0;
  return f;
}

int mf_close(memfile *f) {
  free(f);
  return 0;
}

int mf_getc(memfile *f) {
  if (f->at < f->size) return f->data[f->at++];
  f->end = 1;
  return -1;
}

size_t mf_read(void *to, size_t size, size_t n, memfile *f) {
  size_t whole;
  if (!size || !n) return 0;
  whole = f->at < f->size ? (size_t)(f->size - f->at) / size : 0;
  if (whole < n) {
    f->end = 1;
    n = whole;
  }
  memcpy(to, f->data + f->at, n * size);
  f->at += (long)(n * size);
  return n;
}

int mf_seek(memfile *f, long offset, int whence) {
  long at = whence == SEEK_SET ? offset : whence == SEEK_CUR ? f->at + offset : f->size + offset;
  if (at < 0) return -1;
  f->at = at;
  f->end = 0;
  return 0;
}

long mf_tell(memfile *f) { return f->at; }

static pico_System pico;
static pico_Engine engine;

OUT void *voice_room(int bytes) { return malloc((size_t)bytes); }
OUT void voice_free(void *p) { free(p); }

/* 0: ready to speak. */
OUT int voice_open(void) {
  static const pico_Char *name = (const pico_Char *)"medart";
  pico_Resource ta = 0, sg = 0;
  pico_Retstring taName, sgName;
  void *room = malloc(ROOM);
  int e;
  if (!room) return 1;
  if ((e = pico_initialize(room, ROOM, &pico))) return e;
  if ((e = pico_loadResource(pico, (const pico_Char *)"ta.bin", &ta))) return e;
  if ((e = pico_loadResource(pico, (const pico_Char *)"sg.bin", &sg))) return e;
  if ((e = pico_getResourceName(pico, ta, taName))) return e;
  if ((e = pico_getResourceName(pico, sg, sgName))) return e;
  if ((e = pico_createVoiceDefinition(pico, name))) return e;
  if ((e = pico_addResourceToVoiceDefinition(pico, name, (const pico_Char *)taName))) return e;
  if ((e = pico_addResourceToVoiceDefinition(pico, name, (const pico_Char *)sgName))) return e;
  return pico_newEngine(pico, name, &engine);
}

/* Hands over part of a text (UTF-8, with its closing zero): the bytes taken, < 0 for an error. */
OUT int voice_put(const char *text, int bytes) {
  pico_Int16 taken = 0;
  return pico_putTextUtf8(engine, (const pico_Char *)text, (pico_Int16)(bytes > 16000 ? 16000 : bytes), &taken) ? -1 : taken;
}

/* One piece of its sound (16-bit mono, 16 kHz): the bytes written, 0 when nothing is left for now, < 0 for an error. */
OUT int voice_get(void *to, int max) {
  pico_Int16 got = 0, type = 0;
  int step;
  do {
    step = pico_getData(engine, to, (pico_Int16)max, &got, &type);
    if (got > 0) return got;
  } while (step == PICO_STEP_BUSY);
  return step == PICO_STEP_IDLE ? 0 : -1;
}

/* Forgets a text half said. */
OUT int voice_reset(void) { return pico_resetEngine(engine, PICO_RESET_SOFT); }
