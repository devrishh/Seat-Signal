# Metro path choice: does sharing a trip between near-equal paths help?

Question from the brief ("how you decide which path a metro passenger took"): we send every trip down its quickest path (running time plus 5 minutes for each change of line). We tried the alternative of sharing a trip between every way of arriving within 5 minutes of the quickest, each weighted by `exp(-extra minutes / 2)`. The run is `SPLIT_MIN=5 METRO_OUT=work/split/metro_split5.json python pipeline/build_metro.py`; with `SPLIT_MIN` unset the script writes a byte-identical `data/metro.json` (MD5 `ef997d28a716bf4054b90ab3df645215`, checked on 6 Dec 2026).

What the split covers: the alternatives are the ways of reaching a station by a different last line, which is what the search already tracks. Two routes that share their last line but differ in the middle are not separated. 1,993 of the 61,857 origin and destination pairs have such an alternative within 5 minutes.

| | Quickest path (used) | Split within 5 minutes |
|---|---|---|
| Hourly exits by station, predicted without the exit counts: correlation r | 0.831 | 0.831 |
| Same, median error | 28% | 28% |
| Hourly exits, fitted with the exit counts: r | 0.989 | 0.989 |
| Same, median error | 10.9% | 10.9% |
| Mean trip length | 41.1 min | 41.1 min |
| Load on a stretch in an hour: median change | | 0.00% |
| Same, 95th percentile / largest change | | 2.3% / 13.5% |
| The ten busiest stretch-hours on a weekday | | the same ten stretches |

Result: the split moves the gate check by less than 0.001 in r, so it does not meet the bar we set (adopt it only if r improves by at least 0.01). We keep the quickest path. On the Blue Line, Red Line and Yellow Line stretches that make up the busiest ten, the loads change by about one person in a thousand. The path rule is not what limits the accuracy of the metro estimate; the gap to the gate data comes from the April 2023 trip table and from the sharing of hourly flow between trains.
