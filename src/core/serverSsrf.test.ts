import test from 'node:test';
import assert from 'node:assert/strict';
import { isPrivateOrReservedIp, validatePublicJobUrlWithDns } from './serverSsrf.ts';

test('isPrivateOrReservedIp detects IPv4 private/loopback/metadata/CGNAT and IPv6 ULA/mapped loopback', () => {
  const blocked = [
    '127.0.0.1',
    '127.12.34.56',
    '10.0.0.5',
    '172.16.0.1',
    '172.31.255.254',
    '192.168.1.1',
    '169.254.169.254',
    '100.64.0.1',
    '0.0.0.0',
    '::1',
    '::',
    'fc00::1',
    'fd12:3456::1',
    'fe80::1',
    '::ffff:127.0.0.1',
    '::ffff:7f00:1',
    '::ffff:169.254.169.254',
  ];
  for (const ip of blocked) {
    assert.equal(isPrivateOrReservedIp(ip), true, `Expected ${ip} to be blocked`);
  }

  const publicIps = ['8.8.8.8', '1.1.1.1', '140.82.113.4', '2606:4700:4700::1111'];
  for (const ip of publicIps) {
    assert.equal(isPrivateOrReservedIp(ip), false, `Expected ${ip} to be allowed`);
  }
});

test('validatePublicJobUrlWithDns blocks DNS rebinding hostnames like localtest.me resolving to 127.0.0.1', async () => {
  const fakeLocalDns = async () => [{ address: '127.0.0.1', family: 4 }];
  const resLocal = await validatePublicJobUrlWithDns('http://localtest.me/admin', fakeLocalDns);
  assert.equal(resLocal.ok, false);

  const fakeMetaDns = async () => [{ address: '169.254.169.254', family: 4 }];
  const resMeta = await validatePublicJobUrlWithDns('https://metadata.attacker.test/', fakeMetaDns);
  assert.equal(resMeta.ok, false);

  const fakeMixedDns = async () => [
    { address: '93.184.216.34', family: 4 },
    { address: '::ffff:10.0.0.1', family: 6 },
  ];
  const resMixed = await validatePublicJobUrlWithDns('https://dualstack.attacker.test/job', fakeMixedDns);
  assert.equal(resMixed.ok, false);

  const fakePublicDns = async () => [{ address: '104.18.22.45', family: 4 }];
  const resOk = await validatePublicJobUrlWithDns('https://boards.greenhouse.io/vtex/jobs/1234', fakePublicDns);
  assert.equal(resOk.ok, true);
});
