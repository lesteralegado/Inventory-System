# Use moving weighted-average costing per batch

The same physical batch can arrive more than once at different prices and from different suppliers, so supplier and purchase cost belong to each Receipt rather than to Batch identity. Each RECEIVE records its actual unit cost; the Batch keeps a moving weighted-average cost rounded to the nearest centavo. Stock movements snapshot the applicable cost so historical valuation remains reproducible.
