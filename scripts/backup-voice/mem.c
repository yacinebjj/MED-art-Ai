/* Plain copies: libc's use instructions that Safari 14 does not know. */
#include <stddef.h>
void *memcpy(void *to, const void *from, size_t n) {
  unsigned char *a = to;
  const unsigned char *b = from;
  while (n--) *a++ = *b++;
  return to;
}
void *memmove(void *to, const void *from, size_t n) {
  unsigned char *a = to;
  const unsigned char *b = from;
  if (a < b) while (n--) *a++ = *b++;
  else while (n--) a[n] = b[n];
  return to;
}
void *memset(void *to, int value, size_t n) {
  unsigned char *a = to;
  while (n--) *a++ = (unsigned char)value;
  return to;
}
