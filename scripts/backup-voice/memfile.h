/* The engine opens its two voice files by name: here they are blocks of memory. */
#ifndef MEDART_MEMFILE_H
#define MEDART_MEMFILE_H
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <stddef.h>
#include <time.h>
typedef struct { const unsigned char *data; long size; long at; int end; } memfile;
memfile *mf_open(const char *name, const char *mode);
int mf_close(memfile *f);
int mf_getc(memfile *f);
size_t mf_read(void *to, size_t size, size_t n, memfile *f);
int mf_seek(memfile *f, long offset, int whence);
long mf_tell(memfile *f);
#ifdef MEDART_USE_MEMFILE
#define fopen(n, m) ((FILE *)mf_open((n), (m)))
#define fclose(f) mf_close((memfile *)(f))
#define fgetc(f) mf_getc((memfile *)(f))
#define fread(p, s, n, f) mf_read((p), (s), (n), (memfile *)(f))
#define fwrite(p, s, n, f) ((size_t)0)
#define fflush(f) 0
#define fseek(f, o, w) mf_seek((memfile *)(f), (long)(o), (w))
#define ftell(f) mf_tell((memfile *)(f))
#define fgetpos(f, p) (*(long *)(p) = mf_tell((memfile *)(f)), 0)
#define fsetpos(f, p) mf_seek((memfile *)(f), *(long *)(p), SEEK_SET)
#define feof(f) (((memfile *)(f))->end)
#define clearerr(f) (((memfile *)(f))->end = 0)
#define clock() 0
#endif
#endif
