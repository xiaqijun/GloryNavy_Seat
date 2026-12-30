package community

import "strings"

// A pilot name can resemble a code. Let the database identify the unique
// active application for this group across the verification message and answers.
func qqGroupCandidateHashes(info officialQQVerifyInfo) [][]byte {
	const limit = 64
	values := []string{info.VerifyMessage}
	for _, item := range info.ReviewQAList {
		values = append(values, item.Answer)
	}
	var hashes [][]byte
	for _, value := range values {
		for _, code := range qqGroupCodePattern.FindAllString(strings.ToUpper(value), limit+1) {
			if len(hashes) >= limit {
				return nil // Never pick a winner from a truncated list.
			}
			hashes = append(hashes, officialChallengeHash(code))
		}
	}
	return hashes
}
