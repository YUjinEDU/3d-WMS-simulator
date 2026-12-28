# Security

## Reporting a vulnerability
Please do not open a public issue for a vulnerability. Use GitHub's private vulnerability reporting: on the repository page, **Security**,
then **Report a vulnerability**. Say what you found, how to see it, and what it could do. You will get an answer on the same page.
If the button is not there, open an issue that says only that you found one and would like a private place to describe it, without details.

## What this project is, for the question of what is a vulnerability
It runs on your own computer and sends your file nowhere: the page is plain files, served from GitHub Pages
(<https://yujinedu.github.io/3d-WMS-simulator/>) or from a local server (`npm start`, or the command of the npm package once it is published), and it
reads and computes your orders in your browser; the lab reads the files you give it and writes its results to a folder on your computer.
- The local server of the package listens on 127.0.0.1 only (`--host` changes that on purpose), serves nothing but the files of the
  page and three data files, and answers 404 for any other path, `..` included.
- The lab and the page take files from you (order files, recordings, JSON). A file that makes them read or write somewhere it should not, run code, or
  hang the machine is a vulnerability. A file that makes them stop with a clear error is not.
- A vulnerability in a package we depend on is reported to that package; tell us too if our use makes it reachable.

## Which versions
The newest commit of the default branch is the version that is looked after; it is what the page is published from. A repair goes there and into
the next release, not into older releases.
