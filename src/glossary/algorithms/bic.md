---
id: bic
title: BIC (Bayesian information criterion)
aliases: Bayesian information criterion, BIC
summary: A score for choosing between models that fit the same data: the fit, plus a charge for every extra parameter, so a term stays only when it explains clearly more than it adds.
refs: schwarz1978
---
The **Bayesian information criterion** compares models of the same observations. For
$n$ residuals with root-mean-square $\sigma$ and $k$ free parameters it is
$n \ln \sigma^2 + k \ln n$; the lower, the better. A model with one more parameter
always fits at least as well, so the fit alone would always choose the largest; the
charge of $\ln n$ a parameter means the extra term has to lower the residual by more
than chance would.

**Optimize Cameras ▸ Best lens model** uses it to choose the [lens distortion](help:lens-distortion)
terms: radial k1 only, k1–k2, k1–k3, or k1–k3 with decentring p1, p2, all solved with the
same poses and points. With many tie points the charge is small, so a lens with real
distortion keeps its terms easily; a term that only fits noise is left out. It does not
say whether the solved lens is right on the ground: that is what checkpoints are for.
