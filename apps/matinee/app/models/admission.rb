class Admission < ApplicationRecord
  belongs_to :booking
  belongs_to :screening
end
