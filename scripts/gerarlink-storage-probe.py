#!/usr/bin/env python3
"""Synthetic Storage probe; Python 3 standard library only."""
import getpass
import json
import re
import struct
import sys
import urllib.error
import urllib.request
import uuid
import zlib

UUID = re.compile(r'[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}\Z')
TOKEN = re.compile(r'[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\Z')

class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def png():
    def chunk(name, data):
        body = name + data
        return struct.pack('>I', len(data)) + body + struct.pack('>I', zlib.crc32(body) & 0xffffffff)
    return (b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', 2, 2, 8, 2, 0, 0, 0))
            + chunk(b'IDAT', zlib.compress(bytes([0,20,90,160,20,90,160]*2))) + chunk(b'IEND', b''))


def request(url, method, headers, data=None):
    req = urllib.request.Request(url, data=data, headers=headers, method=method)
    try:
        with urllib.request.build_opener(NoRedirect(), urllib.request.ProxyHandler({})).open(req, timeout=25) as res:
            body = res.read(32769)
            if len(body) > 32768:
                raise ValueError('RESPONSE_LIMIT')
            return res.status, body
    except urllib.error.HTTPError as e:
        code = e.code
        e.close()
        return code, b''


def validate_config(origin, key, uid, email, password):
    if not re.fullmatch(r'https://[a-z0-9]{20}\.supabase\.co', origin):
        raise ValueError('INVALID_PROJECT_URL')
    if not re.fullmatch(r'sb_publishable_[A-Za-z0-9_-]{10,200}', key):
        raise ValueError('INVALID_PUBLISHABLE_KEY')
    if not UUID.fullmatch(uid):
        raise ValueError('INVALID_USER_UUID')
    if not re.fullmatch(r'[^\s@]+@[^\s@]+\.[^\s@]+', email):
        raise ValueError('INVALID_EMAIL')
    if not password:
        raise ValueError('PASSWORD_EMPTY')
    if len(password) > 256:
        raise ValueError('PASSWORD_TOO_LONG_MAX_256')


def run(origin, key, uid, email, password, call=request, report=print):
    validate_config(origin, key, uid, email, password)
    base = origin + '/storage/v1'
    bucket = 'runner-media-private'
    path = uid + '/' + str(uuid.uuid4()) + '.png'
    obj = bucket + '/' + path
    image = png()
    stage, uploaded, success = 'AUTH', False, False
    headers = {}
    def check(status):
        if not 200 <= status < 300:
            raise ValueError('HTTP_' + str(status))
    def post(url, data, hdr):
        return call(url, 'POST', dict(hdr, **{'Content-Type':'application/json'}), json.dumps(data).encode())
    try:
        status, body = post(origin+'/auth/v1/token?grant_type=password', {'email':email,'password':password}, {'apikey':key})
        check(status)
        data = json.loads(body)
        token = data.get('access_token', '')
        if data.get('user', {}).get('id') != uid or not isinstance(token, str) or len(token)>8192 or not TOKEN.fullmatch(token):
            raise ValueError('AUTH_IDENTITY_INVALID')
        headers = {'apikey':key,'Authorization':'Bearer '+token}
        report('AUTH_OK')
        stage = 'UPLOAD'
        status, _ = call(base+'/object/'+obj, 'POST', dict(headers, **{'Content-Type':'image/png','x-upsert':'false'}), image)
        check(status)
        uploaded = True
        report('UPLOAD_OK')
        stage = 'UNSIGNED_ACCESS'
        status, _ = call(base+'/object/public/'+obj,'GET',{})
        if status not in (400,401,403,404):
            raise ValueError('UNSIGNED_ACCESS_UNEXPECTED')
        report('UNSIGNED_ACCESS_DENIED')
        stage = 'SIGN'
        status, body = post(base+'/object/sign/'+obj,{'expiresIn':3600},headers)
        check(status)
        rel = json.loads(body).get('signedURL','')
        prefix = '/object/sign/'+obj+'?token='
        if not isinstance(rel,str) or len(rel)>8192 or not rel.startswith(prefix) or not TOKEN.fullmatch(rel[len(prefix):]):
            raise ValueError('SIGNED_URL_INVALID')
        report('SIGNED_URL_OK')
        stage = 'DOWNLOAD'
        status, body = call(base+rel,'GET',{})
        check(status)
        if body != image:
            raise ValueError('SYNTHETIC_BYTES_DIFFER')
        report('SIGNED_DOWNLOAD_BYTES_OK')
        success = True
    except Exception as e:
        msg = str(e)
        safe = re.fullmatch(r'HTTP_[1-5][0-9]{2}|AUTH_IDENTITY_INVALID|UNSIGNED_ACCESS_UNEXPECTED|SIGNED_URL_INVALID|SYNTHETIC_BYTES_DIFFER|RESPONSE_LIMIT',msg)
        report('PROBE_FAILED '+stage+' '+(msg if safe else 'TRANSPORT_OR_RESPONSE_ERROR'))
    finally:
        if uploaded:
            try:
                status, _ = call(base+'/object/'+bucket,'DELETE',dict(headers,**{'Content-Type':'application/json'}),json.dumps({'prefixes':[path]}).encode())
                check(status)
                status, _ = call(base+'/object/authenticated/'+obj,'GET',headers)
                if status not in (400,403,404):
                    raise ValueError('CLEANUP_NOT_VERIFIED')
                report('CLEANUP_OK')
            except Exception:
                report('CLEANUP_FAILED: synthetic object may remain')
                success = False
    if success:
        report('RUNNER_STORAGE_PROBE_OK')
    return success


def write_altare_config(origin, key, uid, email, password):
    import os
    validate_config(origin, key, uid, email, password)
    def quote(value):
        if any(ord(c) < 32 or ord(c) == 127 for c in value):
            raise ValueError('CONFIG_CONTROL_CHARACTER')
        for delimiter in ("'", '"', chr(96)):
            if delimiter not in value:
                return delimiter + value + delimiter
        raise ValueError('CONFIG_UNSUPPORTED_QUOTING')
    values = {
        'RUNNER_MEDIA_STORAGE_URL': origin,
        'RUNNER_MEDIA_STORAGE_KEY': key,
        'RUNNER_MEDIA_STORAGE_USER_ID': uid,
        'RUNNER_MEDIA_STORAGE_EMAIL': email,
        'RUNNER_MEDIA_STORAGE_PASSWORD': password,
    }
    content = ''.join(k + '=' + quote(v) + '\n' for k,v in values.items())
    filename = '.altare-storage.env'
    # Never replace an existing file or follow a symlink.
    fd = os.open(filename, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    try:
        with os.fdopen(fd, 'w', encoding='utf-8') as output:
            output.write(content)
    except Exception:
        try:
            os.unlink(filename)
        except OSError:
            pass
        raise
    print('ALTARE_PRIVATE_CONFIG_CREATED')


def main():
    args = sys.argv[1:]
    prepare = len(args) == 4 and args[0] == '--prepare-altare'
    if prepare:
        args = args[1:]
    if len(args) != 3:
        print('INVALID_ARGUMENT_COUNT'); return 1
    if not sys.stdin.isatty():
        print('INTERACTIVE_TERMINAL_REQUIRED'); return 1
    import warnings
    warnings.simplefilter('error', getpass.GetPassWarning)
    try:
        email = input('E-mail do usuario exclusivo: ').strip()
    except (Exception, KeyboardInterrupt):
        print('EMAIL_INPUT_INTERRUPTED'); return 1
    try:
        password = getpass.getpass('Senha (oculta): ')
    except getpass.GetPassWarning:
        print('TERMINAL_CANNOT_HIDE_PASSWORD'); return 1
    except (Exception, KeyboardInterrupt):
        print('PASSWORD_INPUT_INTERRUPTED'); return 1
    try:
        validate_config(*args, email, password)
    except ValueError as e:
        print('CONFIG_FAILED ' + str(e)); return 1
    try:
        if not run(*args,email,password): return 1
        if prepare:
            try:
                write_altare_config(*args,email,password)
            except FileExistsError:
                print('ALTARE_CONFIG_ALREADY_EXISTS'); return 1
            except Exception:
                print('ALTARE_CONFIG_WRITE_FAILED'); return 1
        return 0
    except (Exception, KeyboardInterrupt):
        print('PROBE_INTERRUPTED'); return 1

if __name__ == '__main__':
    sys.exit(main())
