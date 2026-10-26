# Two sum, in the sandbox

A first exercise for the code sandbox. Press **▶ Try it** under the code: it opens in an editor, and **Run tests** runs it against the cases under it, on this device (it works with the hub out of reach). What `console.log` prints, the value the code ends with, and each case's result show in the output.

## The problem

Given an array of numbers `nums` and a number `target`, return the positions of the two numbers that add up to `target`. Each input has exactly one answer, and a position may not be used twice.

The straightforward way tries every pair: two loops, so the work grows with the square of the array's length. The version below does one pass instead, remembering each number it has seen in a `Map` (number → position): for each number, the one it needs is `target - nums[i]`, and a `Map` answers "seen it?" in constant time.

```js
const twoSum = (nums, target) => {
  const seen = new Map();
  for (let i = 0; i < nums.length; i++) {
    const need = target - nums[i];
    if (seen.has(need)) return [seen.get(need), i];
    seen.set(nums[i], i);
  }
};

console.log(twoSum([2, 7, 11, 15], 9));
```

```tests
twoSum([2, 7, 11, 15], 9) => [0, 1]
twoSum([3, 2, 4], 6) => [1, 2]
twoSum([3, 3], 6) => [0, 1]
```

## Try

- Break it on purpose: change `seen.set(nums[i], i)` to come *before* the `if`. Which case fails, and why? (Hint: `[3, 2, 4]` with target 6.)
- Add a case of your own under the others, one a line: `call => expected`.
- Write the two-loop version under a new name and check it against the same cases. Which line of each tells you how the time grows?

The test cases are written `call => expected`, both in JavaScript; a line with no `=>` just shows what the call returns. What you type is kept on this device, under this block; **Reset** puts back the code as it is here.
