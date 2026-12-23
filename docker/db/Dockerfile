# PostgreSQL as before, with pgvector added for matching by meaning.
#
# It is built on the image that compose used until now and not on
# pgvector/pgvector, which is Debian: another C library sorts text in another
# way and breaks the text indexes of a volume made here, and its files belong
# to another user id. See docs/semantic-matching.md before you change the base.
FROM postgres:17-alpine AS build
ARG PGVECTOR_VERSION=1.0.0
ARG PGVECTOR_SHA256=4c51677b5620bce4544f06b34e354805ce05662be58927ae6119ce54c4d15952
RUN apk add --no-cache gcc make musl-dev
WORKDIR /src
RUN wget -qO pgvector.tar.gz "https://github.com/pgvector/pgvector/archive/refs/tags/v${PGVECTOR_VERSION}.tar.gz" \
  && echo "${PGVECTOR_SHA256}  pgvector.tar.gz" | sha256sum -c - \
  && tar xzf pgvector.tar.gz --strip-components=1
# No OPTFLAGS: the default is made for the processor of the machine that
# builds. No LLVM: the server compiles the queries without help from here.
RUN make OPTFLAGS="" with_llvm=no \
  && make install with_llvm=no DESTDIR=/out

FROM postgres:17-alpine
COPY --from=build /out/ /
