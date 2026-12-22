import { test } from '@japa/runner'
import { isPublicAddress, publicUrlProblem } from '#domain/public_address'

test.group('isPublicAddress', () => {
  test('{$self} is public')
    .with([
      '8.8.8.8',
      '1.1.1.1',
      '11.0.0.1',
      '100.63.255.255',
      '100.128.0.1',
      '172.15.255.255',
      '172.32.0.1',
      '192.167.1.1',
      '168.63.129.17',
      '223.255.255.255',
      '2606:4700:4700::1111',
      '2a00:1450:4001:81b::200e',
      '2001:4860:4860::8888',
    ])
    .run(({ assert }, address) => {
      assert.isTrue(isPublicAddress(address))
    })

  test('{$self} is not')
    .with([
      '0.0.0.0',
      '10.0.0.1',
      '100.64.0.1',
      '100.100.100.200',
      '127.0.0.1',
      '127.255.255.254',
      '168.63.129.16',
      '169.254.169.254',
      '172.16.0.1',
      '172.31.255.255',
      '192.0.0.192',
      '192.0.2.1',
      '192.88.99.1',
      '192.168.1.1',
      '198.19.0.1',
      '198.51.100.1',
      '203.0.113.1',
      '224.0.0.1',
      '240.0.0.1',
      '255.255.255.255',
      '::',
      '::1',
      // IPv4 in the clothes of IPv6: mapped, compatible, NAT64, 6to4, Teredo.
      '::ffff:127.0.0.1',
      '::ffff:7f00:1',
      '::ffff:8.8.8.8',
      '::127.0.0.1',
      '64:ff9b::7f00:1',
      '64:ff9b:1::a00:1',
      '2002:7f00:1::',
      '2001:0:4136:e378:8000:63bf:3fff:fdd2',
      '100::1',
      'fc00::1',
      'fd00:ec2::254',
      'fd20:ce::254',
      'fe80::1',
      'fe80::1%eth0',
      '2606:4700::1111%eth0',
      'fec0::1',
      'ff02::1',
      '2001:db8::1',
      '3fff::1',
      '5f00::1',
      // Not addresses.
      '',
      'localhost',
      '127.1',
      '2130706433',
      '0x7f.0.0.1',
      '8.8.8.8 ',
    ])
    .run(({ assert }, address) => {
      assert.isFalse(isPublicAddress(address))
    })
})

test.group('publicUrlProblem', () => {
  test('{$self} can be used')
    .with([
      'https://api.openai.com/v1',
      'https://models.example.com:8443/v1',
      'https://8.8.8.8/v1',
      'https://[2606:4700:4700::1111]/v1',
    ])
    .run(({ assert }, url) => {
      assert.isNull(publicUrlProblem(url))
    })

  test('{$self} cannot')
    .with([
      'nonsense',
      'http://api.openai.com/v1',
      'file:///etc/passwd',
      'https://user:secret@api.openai.com/v1',
      'https://localhost/v1',
      'https://localhost./v1',
      'https://foo.localhost/v1',
      'https://db/v1',
      'https://printer.local/v1',
      'https://metadata.google.internal/v1',
      'https://127.0.0.1/v1',
      // The same address, spelled in ways a browser understands.
      'https://127.1/v1',
      'https://2130706433/v1',
      'https://0x7f000001/v1',
      'https://0177.0.0.1/v1',
      'https://[::1]/v1',
      'https://[::ffff:169.254.169.254]/v1',
    ])
    .run(({ assert }, url) => {
      assert.isString(publicUrlProblem(url))
    })
})
