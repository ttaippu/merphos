# Libraries available in every cell without importing them.
# One statement per line (or per block). Edit freely; changes apply after Restart.
# A line that fails is skipped silently, so a typo here never breaks the app.

import numpy as np
import pandas as pd
pd.options.future.infer_string = False   # text columns show as 'object', like the ISLP book (pandas 3 would say 'str')
import matplotlib.pyplot as plt
import seaborn as sns
import scipy as sp
import scipy.stats
import statsmodels.api as sm
import statsmodels.formula.api as smf
import sklearn
import torch
import torch.nn as nn
import torch.nn.functional as F
import ISLP
from ISLP import load_data
from ISLP.models import ModelSpec, summarize, poly, sklearn_sm
